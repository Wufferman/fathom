import type { Migration } from "./schema.js";

export const CORE_MODULE_ID = "core";

export const coreMigrations: Migration[] = [
  {
    name: "0001_core",
    ops: [
      {
        op: "createTable",
        table: {
          name: "organization",
          columns: [
            { name: "name", type: "text" },
            { name: "scope_statement", type: "longtext", nullable: true },
            { name: "scope_boundaries", type: "json", nullable: true },
            { name: "settings", type: "json", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "app_user",
          columns: [
            { name: "email", type: "text", unique: true },
            { name: "display_name", type: "text" },
            { name: "password_hash", type: "text", nullable: true },
            { name: "roles", type: "json" },
            { name: "experience_mode", type: "text" },
            { name: "locale", type: "text", nullable: true },
            { name: "active", type: "bool" },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "app_session",
          columns: [
            { name: "user_id", type: "id" },
            { name: "token_hash", type: "text", unique: true },
            { name: "csrf_token", type: "text" },
            { name: "expires_at", type: "timestamp" },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "module_state",
          columns: [
            { name: "enabled", type: "bool" },
            { name: "settings", type: "json", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "audit_log",
          standard: false,
          columns: [
            { name: "id", type: "id", primaryKey: true },
            { name: "seq", type: "int", unique: true },
            { name: "at", type: "timestamp" },
            { name: "actor", type: "text", nullable: true },
            { name: "action", type: "text" },
            { name: "entity_type", type: "text" },
            { name: "entity_id", type: "text", nullable: true },
            { name: "diff", type: "json", nullable: true },
            { name: "prev_hash", type: "text" },
            { name: "hash", type: "text" },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "framework",
          columns: [
            { name: "urn", type: "text", unique: true },
            { name: "ref_id", type: "text" },
            { name: "name", type: "text" },
            { name: "version", type: "text" },
            { name: "provider", type: "text", nullable: true },
            { name: "copyright", type: "longtext", nullable: true },
            { name: "license", type: "text", nullable: true },
            { name: "description", type: "longtext", nullable: true },
            { name: "pack_version", type: "text" },
            { name: "enabled", type: "bool" },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "requirement_node",
          columns: [
            { name: "framework_id", type: "id" },
            { name: "parent_id", type: "id", nullable: true },
            { name: "urn", type: "text" },
            { name: "ref_id", type: "text" },
            { name: "short_title", type: "text" },
            { name: "kind", type: "text" },
            { name: "assessable", type: "bool" },
            { name: "sort", type: "int" },
            { name: "tags", type: "json", nullable: true },
            { name: "guidance", type: "longtext", nullable: true },
            { name: "user_text", type: "longtext", nullable: true },
          ],
          indexes: [
            { name: "requirement_node_fw", columns: ["framework_id"] },
            { name: "requirement_node_urn", columns: ["urn"], unique: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "requirement_state",
          columns: [
            { name: "applicable", type: "bool" },
            { name: "exclusion_reason", type: "longtext", nullable: true },
            { name: "inclusion_reason", type: "longtext", nullable: true },
            { name: "depth", type: "int", nullable: true },
            { name: "status", type: "text" },
            { name: "owner_id", type: "id", nullable: true },
            { name: "implementation_note", type: "longtext", nullable: true },
            { name: "next_review_at", type: "timestamp", nullable: true },
            { name: "review_cycle_months", type: "int", nullable: true },
            { name: "maturity", type: "int", nullable: true },
            { name: "approved_by", type: "id", nullable: true },
            { name: "approved_at", type: "timestamp", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "depth_rule",
          columns: [
            { name: "scope", type: "text" },
            { name: "target", type: "text", nullable: true },
            { name: "depth", type: "int" },
            { name: "priority", type: "int" },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "mapping",
          columns: [
            { name: "source_urn", type: "text" },
            { name: "target_urn", type: "text" },
            { name: "relationship", type: "text" },
            { name: "note", type: "longtext", nullable: true },
            { name: "pack", type: "text", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "document",
          columns: [
            { name: "kind", type: "text" },
            { name: "title", type: "text" },
            { name: "doc_type", type: "text" },
            { name: "owner_id", type: "id", nullable: true },
            { name: "classification", type: "text", nullable: true },
            { name: "review_cycle_months", type: "int", nullable: true },
            { name: "next_review_at", type: "timestamp", nullable: true },
            { name: "status", type: "text" },
            { name: "version_label", type: "text", nullable: true },
            { name: "body", type: "longtext", nullable: true },
            { name: "approval", type: "json", nullable: true },
            { name: "external_ref_id", type: "id", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "external_ref",
          columns: [
            { name: "connector_id", type: "text" },
            { name: "external_id", type: "text" },
            { name: "version_id", type: "text", nullable: true },
            { name: "follow_latest", type: "bool" },
            { name: "title", type: "text" },
            { name: "mime_type", type: "text", nullable: true },
            { name: "last_seen_version", type: "text", nullable: true },
            { name: "status", type: "text", nullable: true },
            { name: "checksum", type: "text", nullable: true },
            { name: "web_url", type: "text", nullable: true },
            { name: "pinned_at", type: "timestamp", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "link",
          columns: [
            { name: "from_type", type: "text" },
            { name: "from_id", type: "text" },
            { name: "to_type", type: "text" },
            { name: "to_id", type: "text" },
            { name: "relation", type: "text" },
          ],
          indexes: [
            { name: "link_from", columns: ["from_type", "from_id"] },
            { name: "link_to", columns: ["to_type", "to_id"] },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "task",
          columns: [
            { name: "title", type: "text" },
            { name: "description", type: "longtext", nullable: true },
            { name: "due_at", type: "timestamp", nullable: true },
            { name: "assignee_id", type: "id", nullable: true },
            { name: "status", type: "text" },
            { name: "source_type", type: "text", nullable: true },
            { name: "source_id", type: "text", nullable: true },
            { name: "recurrence_months", type: "int", nullable: true },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "checklist_item",
          columns: [
            { name: "framework_id", type: "id" },
            { name: "key", type: "text" },
            { name: "clause", type: "text" },
            { name: "title", type: "text" },
            { name: "suggested_doc_type", type: "text", nullable: true },
            { name: "sort", type: "int" },
          ],
        },
      },
      {
        op: "createTable",
        table: {
          name: "connector_config",
          columns: [
            { name: "kind", type: "text" },
            { name: "name", type: "text" },
            { name: "base_url", type: "text", nullable: true },
            { name: "token_hint", type: "text", nullable: true },
            { name: "settings", type: "json", nullable: true },
            { name: "enabled", type: "bool" },
            { name: "change_cursor", type: "text", nullable: true },
          ],
        },
      },
    ],
  },
  {
    name: "0002_auth_mfa_sso",
    ops: [
      { op: "addColumn", table: "app_user", column: { name: "totp_secret", type: "text", nullable: true } },
      { op: "addColumn", table: "app_user", column: { name: "totp_enabled", type: "bool", nullable: true } },
      { op: "addColumn", table: "app_user", column: { name: "totp_last_step", type: "int", nullable: true } },
      {
        op: "addColumn",
        table: "app_user",
        column: { name: "recovery_codes", type: "json", nullable: true },
      },
      { op: "addColumn", table: "app_user", column: { name: "oidc_subject", type: "text", nullable: true } },
      {
        op: "addColumn",
        table: "app_user",
        column: { name: "last_login_at", type: "timestamp", nullable: true },
      },
      {
        op: "addColumn",
        table: "app_session",
        column: { name: "auth_method", type: "text", nullable: true },
      },
      { op: "createIndex", table: "app_user", name: "app_user_oidc_subject", columns: ["oidc_subject"] },
    ],
  },
  {
    // On its own, not in the organisation's settings: those are readable without signing in.
    name: "0003_mail_settings",
    ops: [
      {
        op: "createTable",
        table: {
          name: "mail_settings",
          columns: [
            { name: "host", type: "text" },
            { name: "port", type: "int" },
            { name: "security", type: "text" },
            { name: "allow_untrusted", type: "bool", nullable: true },
            { name: "username", type: "text", nullable: true },
            { name: "password", type: "longtext", nullable: true },
            { name: "from_address", type: "text" },
            { name: "notify_to", type: "json", nullable: true },
            { name: "address", type: "text", nullable: true },
          ],
        },
      },
    ],
  },
];
