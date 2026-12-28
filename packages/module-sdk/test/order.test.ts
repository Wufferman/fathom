import { describe, expect, it } from "vitest";
import { resolveOrder } from "../src/index.js";

describe("module dependency resolution", () => {
  it("orders dependencies first and tolerates missing optional deps", () => {
    const mods = [
      { id: "capa", dependsOn: [{ id: "audits", optional: true }] },
      { id: "risks", dependsOn: [{ id: "assets" }] },
      { id: "assets" },
      { id: "x", dependsOn: [{ id: "gone", optional: true }] },
    ];
    const ids = resolveOrder(mods).map((m) => m.id);
    expect(ids.indexOf("assets")).toBeLessThan(ids.indexOf("risks"));
    expect(ids).toHaveLength(4);
  });
  it("throws on cycles and unknown required deps", () => {
    expect(() =>
      resolveOrder([
        { id: "a", dependsOn: [{ id: "b" }] },
        { id: "b", dependsOn: [{ id: "a" }] },
      ]),
    ).toThrow(/cycle/);
    expect(() => resolveOrder([{ id: "a", dependsOn: [{ id: "zz" }] }])).toThrow(/unknown/);
  });
});
