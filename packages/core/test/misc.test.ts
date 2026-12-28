import { describe, expect, it } from "vitest";
import { can, roleAllows } from "../src/rbac.js";
import { buildRequest, mergeHttpInput } from "../src/http.js";
import { canonicalJson } from "../src/util.js";
import { hashEntry, GENESIS_HASH } from "../src/audit.js";

describe("RBAC", () => {
  it("maps roles to permissions", () => {
    expect(roleAllows("viewer", "risks.read")).toBe(true);
    expect(roleAllows("viewer", "risks.write")).toBe(false);
    expect(roleAllows("contributor", "risks.write")).toBe(true);
    expect(roleAllows("contributor", "risks.approve")).toBe(false);
    expect(roleAllows("auditor", "findings.write")).toBe(true);
    expect(roleAllows("auditor", "risks.write")).toBe(false);
    expect(roleAllows("isms_manager", "admin.modules")).toBe(false);
    expect(roleAllows("admin", "admin.modules")).toBe(true);
    expect(can(null, "risks.read")).toBe(false);
  });
});

describe("HTTP mapping", () => {
  it("builds REST requests from op definitions", () => {
    expect(buildRequest({ method: "GET", path: "/risks/risk/:id" }, { id: "a b", x: [1] })).toEqual({
      method: "GET",
      url: "/api/risks/risk/a%20b?x=%5B1%5D",
    });
    expect(buildRequest({ method: "PUT", path: "/r/:id" }, { id: "1", title: "t" })).toEqual({
      method: "PUT",
      url: "/api/r/1",
      body: '{"title":"t"}',
    });
  });
  it("merges params, query and body", () => {
    expect(mergeHttpInput({ id: "1" }, { a: "true", b: "[1,2]", c: "x" }, { d: 2 })).toEqual({
      id: "1",
      a: true,
      b: [1, 2],
      c: "x",
      d: 2,
    });
  });
});

describe("audit hashing", () => {
  it("is canonical and order independent", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3] } })).toBe('{"a":{"c":[3],"d":2},"b":1}');
    const e = {
      seq: 1,
      at: "t",
      actor: null,
      action: "x",
      entity_type: "y",
      entity_id: null,
      diff: { b: 1, a: 2 },
      prev_hash: GENESIS_HASH,
    };
    expect(hashEntry(e)).toBe(hashEntry({ ...e, diff: { a: 2, b: 1 } }));
    expect(hashEntry(e)).not.toBe(hashEntry({ ...e, action: "z" }));
  });
});
