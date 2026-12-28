/**
 * Depth engine. Effective depth for a requirement node is resolved in this order:
 *   1. explicit requirement_state.depth (incl. 0 = not applicable, requires justification)
 *   2. "node" rule on the node itself or its nearest ancestor (applies to the subtree)
 *   3. "tag" rules matching any of the node's tags (highest priority, then highest depth)
 *   4. "framework" rule
 *   5. "global" rule
 *   6. default: 1 (Track)
 * Rules may only set 1..3; "Not applicable" is always an explicit, justified decision.
 * Mandatory clauses (kind = "clause") can never resolve below 1.
 */
export type Depth = 0 | 1 | 2 | 3;
export const DEPTHS: Depth[] = [0, 1, 2, 3];
export const DEPTH_KEYS = ["not_applicable", "track", "manage", "assure"] as const;

export type DepthScope = "global" | "framework" | "node" | "tag";

export interface DepthRule {
  id: string;
  scope: DepthScope;
  target: string | null;
  depth: number;
  priority: number;
}

export interface DepthNode {
  id: string;
  framework_id: string;
  kind: string;
  tags: string[];
  /** Ids from parent up to root. */
  ancestors: string[];
}

export type DepthSource = "explicit" | "node" | "tag" | "framework" | "global" | "default";

export interface EffectiveDepth {
  depth: Depth;
  source: DepthSource;
  ruleId?: string;
}

const clamp = (d: number): Depth => Math.max(0, Math.min(3, Math.round(d))) as Depth;

export function effectiveDepth(
  node: DepthNode,
  rules: DepthRule[],
  explicit?: number | null,
): EffectiveDepth {
  const floor = node.kind === "clause" ? 1 : 0;
  const fin = (r: EffectiveDepth): EffectiveDepth => (r.depth < floor ? { ...r, depth: floor as Depth } : r);
  if (explicit !== null && explicit !== undefined) return fin({ depth: clamp(explicit), source: "explicit" });

  const nodeRules = rules.filter((r) => r.scope === "node");
  for (const id of [node.id, ...node.ancestors]) {
    const r = best(nodeRules.filter((x) => x.target === id));
    if (r) return fin({ depth: clamp(Math.max(1, r.depth)), source: "node", ruleId: r.id });
  }
  const tagRule = best(rules.filter((r) => r.scope === "tag" && r.target && node.tags.includes(r.target)));
  if (tagRule) return fin({ depth: clamp(Math.max(1, tagRule.depth)), source: "tag", ruleId: tagRule.id });
  const fw = best(rules.filter((r) => r.scope === "framework" && r.target === node.framework_id));
  if (fw) return fin({ depth: clamp(Math.max(1, fw.depth)), source: "framework", ruleId: fw.id });
  const g = best(rules.filter((r) => r.scope === "global"));
  if (g) return fin({ depth: clamp(Math.max(1, g.depth)), source: "global", ruleId: g.id });
  return fin({ depth: 1, source: "default" });
}

function best(rs: DepthRule[]): DepthRule | undefined {
  return [...rs].sort((a, b) => b.priority - a.priority || b.depth - a.depth)[0];
}

/** What each depth level unlocks; shared by UI and validation. */
export const DEPTH_FEATURES: Record<Depth, string[]> = {
  0: ["exclusion_reason"],
  1: ["status", "owner", "implementation_note"],
  2: ["status", "owner", "implementation_note", "links", "evidence", "review_cycle", "inclusion_reason"],
  3: [
    "status",
    "owner",
    "implementation_note",
    "links",
    "evidence",
    "review_cycle",
    "inclusion_reason",
    "control_tests",
    "metrics",
    "approval",
    "maturity",
  ],
};
