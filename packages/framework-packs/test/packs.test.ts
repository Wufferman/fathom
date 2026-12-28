import { describe, expect, it } from "vitest";
import { flattenPack, frameworkPackSchema, lintPack, mappingPackSchema } from "@fathom/core";
import { FRAMEWORK_PACKS, MAPPING_PACKS, iso27001, packByUrn } from "../src/index.js";

describe("framework packs", () => {
  it("validate against the pack schema and pass the licensing lint", () => {
    for (const p of FRAMEWORK_PACKS) {
      expect(() => frameworkPackSchema.parse(p)).not.toThrow();
      expect(lintPack(p)).toEqual([]);
    }
  });
  it("ISO 27001 has 93 Annex A controls split 37/8/14/34", () => {
    const flat = flattenPack(iso27001);
    const controls = flat.filter((n) => n.kind === "control");
    expect(controls).toHaveLength(93);
    const count = (t: string) => controls.filter((c) => c.tags?.includes(`theme:${t}`)).length;
    expect([count("organizational"), count("people"), count("physical"), count("technological")]).toEqual([
      37, 8, 14, 34,
    ]);
    expect(new Set(flat.map((n) => n.refId)).size).toBe(flat.length);
  });
  it("mapping entries reference existing nodes", () => {
    for (const m of MAPPING_PACKS) {
      mappingPackSchema.parse(m);
      const src = new Set(flattenPack(packByUrn(m.source) as never).map((n) => n.refId));
      const tgt = new Set(flattenPack(packByUrn(m.target) as never).map((n) => n.refId));
      for (const e of m.entries) {
        expect(src.has(e.source), `${m.urn} source ${e.source}`).toBe(true);
        expect(tgt.has(e.target), `${m.urn} target ${e.target}`).toBe(true);
      }
    }
  });
  it("lint rejects long titles in structure-only packs", () => {
    const bad = {
      ...iso27001,
      nodes: [
        { refId: "X", title: "one two three four five six seven eight nine", kind: "control" as const },
      ],
    };
    expect(lintPack(bad)).toHaveLength(1);
  });
});
