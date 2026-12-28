import { describe, expect, it } from "vitest";
import { effectiveDepth, type DepthRule } from "../src/depth.js";

const node = (o: Partial<Parameters<typeof effectiveDepth>[0]> = {}) => ({
  id: "n",
  framework_id: "fw",
  kind: "control",
  tags: ["type:preventive"],
  ancestors: ["theme", "root"],
  ...o,
});
const rule = (
  scope: DepthRule["scope"],
  target: string | null,
  depth: number,
  priority = 0,
  id = `${scope}-${target}`,
): DepthRule => ({ id, scope, target, depth, priority });

describe("depth engine precedence", () => {
  it("defaults to Track", () => expect(effectiveDepth(node(), [])).toEqual({ depth: 1, source: "default" }));
  it("global < framework < tag < node < explicit", () => {
    const rules = [rule("global", null, 2)];
    expect(effectiveDepth(node(), rules).source).toBe("global");
    rules.push(rule("framework", "fw", 3));
    expect(effectiveDepth(node(), rules)).toMatchObject({ depth: 3, source: "framework" });
    rules.push(rule("tag", "type:preventive", 1));
    expect(effectiveDepth(node(), rules)).toMatchObject({ depth: 1, source: "tag" });
    rules.push(rule("node", "root", 2));
    expect(effectiveDepth(node(), rules)).toMatchObject({ depth: 2, source: "node" });
    rules.push(rule("node", "theme", 3));
    expect(effectiveDepth(node(), rules)).toMatchObject({ depth: 3, source: "node", ruleId: "node-theme" }); // nearest ancestor wins
    expect(effectiveDepth(node(), rules, 0)).toMatchObject({ depth: 0, source: "explicit" });
  });
  it("tag rules: higher priority, then higher depth", () => {
    const n = node({ tags: ["a", "b"] });
    expect(effectiveDepth(n, [rule("tag", "a", 2, 0), rule("tag", "b", 3, 0)]).depth).toBe(3);
    expect(effectiveDepth(n, [rule("tag", "a", 2, 5), rule("tag", "b", 3, 0)]).depth).toBe(2);
  });
  it("rules cannot exclude; clauses never drop below Track", () => {
    expect(effectiveDepth(node(), [rule("global", null, 0)]).depth).toBe(1);
    expect(effectiveDepth(node({ kind: "clause" }), [], 0).depth).toBe(1);
  });
});
