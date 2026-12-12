import { forbidden } from "./util.js";

export const ROLES = ["admin", "isms_manager", "contributor", "auditor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface Actor {
  userId: string;
  displayName: string;
  roles: Role[];
  experienceMode: ExperienceMode;
}

export type ExperienceMode = "simple" | "standard" | "expert";

/** Permission strings look like "<area>.<verb>", e.g. "risks.write", "admin.modules". */
export function roleAllows(role: Role, permission: string): boolean {
  const [area, verb] = permission.split(".");
  switch (role) {
    case "admin":
      return true;
    case "isms_manager":
      return area !== "admin";
    case "contributor":
      return verb === "read" || verb === "write";
    case "auditor":
      return verb === "read" || ((area === "audits" || area === "findings") && verb === "write");
    case "viewer":
      return verb === "read";
  }
}

export function can(actor: Actor | null | undefined, permission: string): boolean {
  if (!actor) return false;
  return actor.roles.some((r) => roleAllows(r, permission));
}

export function assertCan(actor: Actor | null | undefined, permission: string): asserts actor is Actor {
  if (!can(actor, permission)) throw forbidden(permission);
}
