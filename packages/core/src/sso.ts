import { sha256Hex } from "./audit.js";
import type { OpContext } from "./kernel.js";
import { ROLES, type Role } from "./rbac.js";
import { actorFromUser, createSession, type UserRow } from "./ops/system.js";
import { AppError, newId } from "./util.js";

export interface OidcPolicy {
  issuer: string;
  /** Create an account on first sign-in when no user with the verified email exists. */
  autoProvision: boolean;
  defaultRoles: Role[];
  /** Claim holding group/role values (e.g. "groups" or "roles"); string or string[]. */
  roleClaim?: string;
  /** Claim value → roles. When the claim maps to at least one role, the user's roles follow the IdP on every sign-in. */
  roleMap?: Record<string, Role[]>;
  /** Lower-case email domains allowed to sign in; empty = any. */
  allowedDomains?: string[];
}

export interface OidcClaims {
  sub: string;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  [k: string]: unknown;
}

/** "groupA=admin,groupB=auditor,groupB=contributor" → { groupA: ["admin"], groupB: ["auditor", "contributor"] } */
export function parseRoleMap(spec: string | undefined): Record<string, Role[]> {
  const out: Record<string, Role[]> = {};
  for (const part of (spec ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const i = part.lastIndexOf("=");
    const value = part.slice(0, i).trim();
    const role = part.slice(i + 1).trim() as Role;
    if (i <= 0 || !ROLES.includes(role))
      throw new Error(
        `Invalid OIDC role mapping "${part}" (expected value=role, role one of ${ROLES.join(", ")})`,
      );
    const list = (out[value] ??= []);
    if (!list.includes(role)) list.push(role);
  }
  return out;
}

export function rolesFromClaims(claims: OidcClaims, policy: OidcPolicy): Role[] {
  if (!policy.roleClaim || !policy.roleMap) return [];
  const raw = claims[policy.roleClaim];
  const values = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? [raw] : [];
  const roles = new Set<Role>();
  for (const v of values) for (const r of policy.roleMap[v] ?? []) roles.add(r);
  return ROLES.filter((r) => roles.has(r));
}

/**
 * Maps a verified ID token to a local user and opens a session. Run inside a transaction.
 * Linking to an existing account by email requires `email_verified: true` from the IdP.
 */
export async function oidcSignIn(ctx: OpContext, claims: OidcClaims, policy: OidcPolicy) {
  const users = ctx.store.table<UserRow>("app_user");
  const subject = sha256Hex(`${policy.issuer}|${claims.sub}`);
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
  const verified = claims.email_verified === true || claims.email_verified === "true";
  let u = await users.find({ oidc_subject: subject });
  if (!u) {
    if (!email || !verified)
      throw new AppError(
        "sso_email_unverified",
        "The identity provider did not send a verified email address",
        403,
      );
    const domain = email.split("@")[1] ?? "";
    if (policy.allowedDomains?.length && !policy.allowedDomains.includes(domain))
      throw new AppError("sso_domain_not_allowed", "This email domain may not sign in", 403);
    u = await users.find({ email });
    if (u?.oidc_subject)
      throw new AppError(
        "sso_subject_mismatch",
        "This account is linked to a different single sign-on identity",
        403,
      );
    if (u) {
      await users.update(u.id, { oidc_subject: subject });
      u = { ...u, oidc_subject: subject };
      await ctx.audit("user.sso_link", "user", u.id, { email });
    } else if (policy.autoProvision) {
      const mapped = rolesFromClaims(claims, policy);
      const row = ctx.stamp(
        {
          id: newId(),
          email,
          display_name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : email,
          password_hash: null,
          roles: mapped.length ? mapped : policy.defaultRoles,
          experience_mode: "simple",
          locale: null,
          active: true,
          oidc_subject: subject,
        } as UserRow,
        true,
      );
      await users.insert(row);
      await ctx.audit("user.create", "user", row.id, { email, roles: row.roles, via: "oidc" });
      u = row;
    } else
      throw new AppError(
        "sso_no_account",
        "No account exists for this email. Ask an administrator to create one.",
        403,
      );
  }
  if (!u.active) throw new AppError("sso_inactive", "This account is deactivated", 403);
  const mapped = rolesFromClaims(claims, policy);
  if (
    mapped.length &&
    mapped.join(",") !== [...u.roles].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b)).join(",")
  ) {
    await users.update(u.id, { roles: mapped });
    await ctx.audit("user.update", "user", u.id, { roles: { from: u.roles, to: mapped }, via: "oidc" });
    u = { ...u, roles: mapped };
  }
  return createSession(ctx.kernel.context(ctx.store, actorFromUser(u)), u, "oidc");
}
