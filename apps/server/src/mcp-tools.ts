/**
 * Fathom's tools for AI clients (through Atrium's MCP gateway): a few that work for every kind of record, instead of one
 * per operation. A model reads every tool's description on every turn and every answer in full, so both are kept short:
 * lists are tables with a limit, and the server does the filtering, counting and looking up of names.
 *
 * Everything is read through the kernel's own operations as the person asking, which decide what they may see.
 */
import type { McpTool } from "@atrium/sdk";
import { can, type Actor, type EntityDef, type Kernel, type OpDef, type Row } from "@fathom/core";

interface Field {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "bool" | "user" | "ref" | "tags";
  options?: string[];
  ref?: string;
  /** In a list when nobody asks for particular fields. */
  list?: boolean;
}
interface Kind {
  type: string;
  op: string;
  title: (r: Row) => string;
  fields: Field[];
  rows?: (rows: Row[]) => Row[];
}
type Args = Record<string, unknown>;

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 200;
/** Long texts are for get_record; there, a document's body still has an end. */
const MAX_CELL = 120;
const MAX_TEXT = 20_000;
const BOOKKEEPING = new Set(["id", "created_at", "created_by", "updated_at", "updated_by"]);

const f = (name: string, type: Field["type"], list = false, more: Partial<Field> = {}): Field => ({
  name,
  label: name.replace(/_(id|at)$/, "").replace(/_/g, " "),
  type,
  list,
  ...more,
});

/** What the core keeps outside the modules' entities. */
const CORE: Kind[] = [
  {
    type: "requirement",
    op: "requirements.list",
    title: (r) => `${String(r.refId)} ${String(r.title)}`,
    rows: (rows) =>
      rows
        .filter((r) => r.assessable)
        .map((r) => ({ ...r, status: r.applicable === false ? "not_applicable" : r.status })),
    fields: [
      f("frameworkId", "ref", true, { label: "framework", ref: "framework" }),
      f("refId", "text", false, { label: "ref" }),
      f("status", "text", true, {
        options: ["not_started", "in_progress", "implemented", "not_applicable"],
      }),
      f("ownerId", "user", true, { label: "owner" }),
      f("nextReviewAt", "date", false, { label: "next review" }),
      f("linkCount", "number", false, { label: "links" }),
      f("tags", "tags"),
    ],
  },
  {
    type: "framework",
    op: "frameworks.list",
    title: (r) => String(r.name),
    fields: [
      f("version", "text", true),
      f("implemented", "number", true, { label: "implemented" }),
      f("total", "number", true, { label: "requirements" }),
      f("enabled", "bool"),
    ],
  },
  {
    type: "document",
    op: "documents.list",
    title: (r) => String(r.title),
    fields: [
      f("doc_type", "text", true, { label: "document type" }),
      f("status", "text", true, { options: ["draft", "in_review", "approved", "retired"] }),
      f("owner_id", "user", true),
      f("next_review_at", "date", true),
      f("version_label", "text", false, { label: "version" }),
      f("classification", "text"),
      f("body", "text"),
    ],
  },
  {
    type: "task",
    op: "tasks.list",
    title: (r) => String(r.title),
    fields: [
      f("status", "text", true, { options: ["open", "in_progress", "done", "cancelled"] }),
      f("due_at", "date", true),
      f("assignee_id", "user", true),
      f("description", "text"),
      f("recurrence_months", "number"),
    ],
  },
  {
    type: "user",
    op: "users.list",
    title: (r) => nameOf(r),
    fields: [f("email", "text", true), f("roles", "tags", true), f("active", "bool")],
  },
];

/** A field as people and models say it: "owner", not "owner_id". */
const said = (x: Field) => x.name.replace(/_?(id|at)$/i, (m) => (/^(_|Id|At)/.test(m) ? "" : m));

const nameOf = (u: Row) => String(u.displayName ?? u.display_name ?? u.email ?? u.id);

const FIELD_TYPES: Partial<Record<string, Field["type"]>> = {
  number: "number",
  date: "date",
  bool: "bool",
  user: "user",
  ref: "ref",
  tags: "tags",
  real: "number",
  int: "number",
  integer: "number",
  timestamp: "date",
};

function kindOf(def: EntityDef): Kind {
  return {
    type: def.type,
    op: `${def.type}.list`,
    title: (r) => String(r[def.titleField] ?? ""),
    fields: [
      ...def.fields
        .filter((x) => x.name !== def.titleField)
        .map((x): Field => ({
          name: x.name,
          label: x.label,
          type: FIELD_TYPES[x.type] ?? "text",
          options: x.options,
          ref: x.ref,
          list: x.type !== "longtext" && (x.list || x.name === "status" || x.type === "user"),
        })),
      ...(def.computedColumns ?? []).map((c) =>
        f(c.name, FIELD_TYPES[c.type] ?? "text", !!c.list, { label: c.label }),
      ),
    ],
  };
}

const allowed = (kernel: Kernel, actor: Actor, op: OpDef | undefined) =>
  !!op &&
  op.permission !== null &&
  (!op.module || kernel.isEnabled(op.module)) &&
  (!op.permission || can(actor, op.permission));

/** The kinds of record this person may read. */
function kindsFor(kernel: Kernel, actor: Actor): Kind[] {
  const entities = kernel
    .enabledModules()
    .flatMap((m) => (m as { entities?: EntityDef[] }).entities ?? [])
    .map(kindOf);
  return [...entities, ...CORE].filter((k) => allowed(kernel, actor, kernel.ops.get(k.op)));
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9æøåäöü]+/g, "");
const day = (v: unknown) => String(v).slice(0, 10);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** One call's view of Fathom: each list is read once. */
function reader(kernel: Kernel, actor: Actor) {
  const kinds = kindsFor(kernel, actor);
  const lists = new Map<string, Promise<Row[]>>();
  const rowsOf = (k: Kind) => {
    let p = lists.get(k.type);
    if (!p) {
      p = kernel.invoke<Row[]>(k.op, {}, actor).then((rows) => k.rows?.(rows) ?? rows);
      lists.set(k.type, p);
    }
    return p;
  };
  const kind = (type: unknown) => {
    const wanted = plain(String(type ?? ""));
    const k = kinds.find((x) => plain(x.type) === wanted || plain(`${x.type}s`) === wanted);
    if (!k)
      throw new Error(`No record type "${String(type)}". Types: ${kinds.map((x) => x.type).join(", ")}`);
    return k;
  };
  const names = new Map<string, Promise<Map<string, string>>>();
  /** id → name of every record of a type; empty when the person may not read them. */
  const namesOf = (type: string) => {
    let p = names.get(type);
    if (!p) {
      const k = kinds.find((x) => x.type === type);
      p = k
        ? rowsOf(k).then((rows) => new Map(rows.map((r) => [r.id, k.title(r)])))
        : Promise.resolve(new Map<string, string>());
      names.set(type, p);
    }
    return p;
  };
  /** A field's value in words: people and records by name, dates as days. Empty: nothing recorded. */
  const show = async (field: Field, r: Row): Promise<string> => {
    const v = r[field.name];
    if (v === null || v === undefined || v === "") return "";
    if (field.type === "user") return (await namesOf("user")).get(String(v)) ?? "someone who left";
    if (field.type === "ref") return (await namesOf(field.ref!)).get(String(v)) ?? "";
    if (field.type === "date") return day(v);
    if (Array.isArray(v)) return v.map(String).join(", ");
    if (typeof v === "object") return JSON.stringify(v);
    if (typeof v === "boolean") return v ? "yes" : "no";
    return String(v);
  };
  return { kinds, kind, rowsOf, show };
}

function fieldOf(k: Kind, name: string): Field {
  const wanted = plain(name);
  const same = (x: Field) => [x.name, said(x), x.label].some((n) => plain(n) === wanted);
  const found =
    k.fields.find(same) ??
    TITLE(wanted) ??
    // "Who": kinds call the responsible person owner, assignee, handler, …
    (WHO.includes(wanted) ? k.fields.find((x) => x.type === "user") : undefined);
  if (found) return found;
  const list = k.fields.map((x) => (x.options ? `${said(x)} (${x.options.join("|")})` : said(x))).join(", ");
  throw new Error(`"${k.type}" has no field "${name}". Fields: title, ${list}`);
}
const WHO = ["owner", "assignee", "assignedto", "responsible", "handler", "person", "user", "who"];
/** Every kind has a title, whatever the field is called. */
const TITLE = (wanted: string): Field | undefined =>
  ["title", "name", "action"].includes(wanted) ? { name: "", label: "title", type: "text" } : undefined;

/** A condition such as "open", ">=15", "<2027-01-01", "!closed", "empty" or a list of values. */
function condition(k: Kind, field: Field, want: unknown): (text: string) => boolean {
  if (Array.isArray(want)) {
    const any = want.map((w) => condition(k, field, w));
    return (t) => any.some((c) => c(t));
  }
  const raw = String(want ?? "empty").trim();
  const [, op = "", rest = ""] = /^(>=|<=|!=|>|<|!|=)?\s*([^]*)$/.exec(raw)!;
  if (op === "!" || op === "!=") {
    const not = condition(k, field, rest);
    return (t) => !not(t);
  }
  const word = plain(rest);
  if (["empty", "none", "null"].includes(word) && !field.options?.some((o) => plain(o) === word))
    return (t) => t === "";
  if (field.type === "number") {
    const n = Number(rest);
    if (Number.isNaN(n))
      throw new Error(`${said(field)} is a number: use 5, ">=15" or "empty", not "${raw}"`);
    return (t) => t !== "" && compare(Number(t) - n, op);
  }
  if (field.type === "date") {
    if (!/^\d{4}(-\d\d(-\d\d)?)?/.test(rest))
      throw new Error(`${said(field)} is a date: use "<2027-01-31", "2027-01" or "empty", not "${raw}"`);
    const d = rest.slice(0, 10);
    return (t) =>
      t !== "" && (op && op !== "=" ? compare(t.slice(0, d.length).localeCompare(d), op) : t.startsWith(d));
  }
  if (field.type === "bool") {
    const yes = ["yes", "true", "1"].includes(word);
    return (t) => (t === "yes") === yes;
  }
  if (field.options) {
    const o = field.options.find((x) => plain(x) === word);
    if (!o) throw new Error(`${said(field)} is one of ${field.options.join(", ")}, not "${raw}"`);
    return (t) => t === o;
  }
  if (op && op !== "=") throw new Error(`${said(field) || "title"} is text: only its words can be matched`);
  return (t) => plain(t).includes(word);
}
const compare = (d: number, op: string) =>
  op === ">" ? d > 0 : op === ">=" ? d >= 0 : op === "<" ? d < 0 : op === "<=" ? d <= 0 : d === 0;

const words = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
const number = (v: unknown, fallback: number, max: number) =>
  Math.min(max, Math.max(0, Math.trunc(Number(v ?? fallback)) || 0));

async function listRecords(kernel: Kernel, actor: Actor, args: Args): Promise<string> {
  const read = reader(kernel, actor);
  const k = read.kind(args.type);
  const all = await read.rowsOf(k);
  const text = (field: Field, r: Row) => (field.name ? read.show(field, r) : Promise.resolve(k.title(r)));

  let rows = all;
  const where = Object.entries((args.where as Args | undefined) ?? {}).map(
    ([name, want]) => [fieldOf(k, name), want] as const,
  );
  for (const [field, want] of where) {
    const ok = condition(k, field, want);
    const keep = await Promise.all(rows.map(async (r) => ok(await text(field, r))));
    rows = rows.filter((_, i) => keep[i]);
  }
  const q = words(args.q);
  if (q.length) {
    const textual = k.fields.filter((x) => !["number", "date", "bool"].includes(x.type));
    const keep = await Promise.all(
      rows.map(async (r) => {
        const s = [k.title(r), ...(await Promise.all(textual.map((x) => read.show(x, r))))]
          .join(" ")
          .toLowerCase();
        return q.every((w) => s.includes(w));
      }),
    );
    rows = rows.filter((_, i) => keep[i]);
  }
  const filtered = where.length > 0 || q.length > 0;
  const count = filtered
    ? `${rows.length} of ${all.length} ${k.type} records match`
    : `${rows.length} ${k.type} records`;

  if (args.count_by) {
    const field = fieldOf(k, String(args.count_by));
    const groups = new Map<string, number>();
    for (const r of rows) {
      const t = (await text(field, r)) || "(empty)";
      groups.set(t, (groups.get(t) ?? 0) + 1);
    }
    const sorted = [...groups].sort((a, b) => b[1] - a[1]);
    return [`${count}, by ${field.label}:`, ...sorted.slice(0, MAX_LIMIT).map(([t, n]) => `${t}: ${n}`)].join(
      "\n",
    );
  }

  const sortName = args.sort ? String(args.sort) : "";
  const sortField = sortName ? fieldOf(k, sortName.replace(/^-/, "")) : undefined;
  if (sortField) {
    const down = sortName.startsWith("-") ? -1 : 1;
    const keyed = await Promise.all(rows.map(async (r) => [await text(sortField, r), r] as const));
    rows = keyed
      .sort(([a], [b]) => {
        // What has no value comes last, either way.
        if (!a || !b) return a ? -1 : b ? 1 : 0;
        return down * (sortField.type === "number" ? Number(a) - Number(b) : a.localeCompare(b));
      })
      .map(([, r]) => r);
  }

  const asked = Array.isArray(args.fields) ? args.fields.map((n) => fieldOf(k, String(n))) : null;
  const columns = [
    ...new Set([
      ...(asked ?? k.fields.filter((x) => x.list)),
      ...where.map(([field]) => field),
      ...(sortField ? [sortField] : []),
    ]),
  ].filter((x) => x.name);
  const limit = number(args.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const offset = number(args.offset, 0, rows.length);
  const page = rows.slice(offset, offset + limit);
  const cells = await Promise.all(page.map((r) => Promise.all(columns.map((c) => read.show(c, r)))));
  // A column that is empty for everyone says nothing, unless it was asked about.
  const used = columns.map((c, i) => !!asked?.includes(c) || cells.some((row) => row[i]));
  const cell = (s: string) => {
    const t = oneLine(s).replace(/\|/g, "/");
    return t.length > MAX_CELL ? `${t.slice(0, MAX_CELL)}…` : t || "-";
  };
  const lines = page.map((r, i) =>
    [cell(k.title(r)), ...cells[i]!.filter((_, c) => used[c]).map(cell)].join(" | "),
  );
  const left = rows.length - offset - page.length;
  // Nothing matches: say what the fields hold, so that the next question is the right one.
  const hints: string[] = [];
  if (!rows.length && q.length > 1) hints.push("Every word of q must be in the record: try fewer words.");
  if (!rows.length)
    for (const [field] of where) {
      const values = new Set(await Promise.all(all.map((r) => text(field, r))));
      if (values.size <= 12)
        hints.push(
          `${said(field) || "title"} is one of: ${[...values].map((v) => v || "(empty)").join(", ")}`,
        );
    }
  return [
    `${count}.`,
    ...hints,
    ...(page.length ? [["title", ...columns.filter((_, i) => used[i]).map(said)].join(" | ")] : []),
    ...lines,
    ...(left > 0
      ? [
          `(${left} more not shown: narrow with where, count with count_by, or go on with offset ${offset + page.length})`,
        ]
      : []),
  ].join("\n");
}

/** A record's fields in words, what it is linked to, and what refers to it. */
async function getRecord(kernel: Kernel, actor: Actor, args: Args): Promise<string> {
  const read = reader(kernel, actor);
  const wanted = String(args.record ?? "").trim();
  if (!wanted) throw new Error("record: the title or reference of the record, e.g. a risk's title or A.8.13");
  const w = plain(wanted);
  const tries: ((x: { r: Row; t: string }) => boolean)[] = [
    (x) => x.r.id === wanted,
    (x) => plain(x.t) === w || (!!x.r.refId && plain(String(x.r.refId)) === w),
    (x) => x.t.toLowerCase().includes(wanted.toLowerCase()),
    (x) => plain(x.t).includes(w),
    (x) => words(wanted).every((p) => x.t.toLowerCase().includes(p)),
  ];
  const look = async (among: Kind[]) => {
    const all: { k: Kind; r: Row; t: string }[] = [];
    for (const k of among) for (const r of await read.rowsOf(k)) all.push({ k, r, t: k.title(r) });
    return tries.map((t) => all.filter(t)).find((h) => h.length) ?? [];
  };
  let hits = await look(args.type ? [read.kind(args.type)] : read.kinds);
  // The wrong type is a smaller mistake than no answer.
  if (!hits.length && args.type) hits = await look(read.kinds);
  if (!hits.length) throw new Error(`No record called "${wanted}". Try search with fewer words.`);
  if (hits.length > 1)
    return [
      `${hits.length} records match "${wanted}"; ask again with type and the full title:`,
      ...hits
        .slice(0, 20)
        .map(
          (h) =>
            `${h.k.type}: ${h.t}${hits.some((o) => o !== h && o.t === h.t && o.k === h.k) ? ` (record "${h.r.id}")` : ""}`,
        ),
    ].join("\n");

  const { k, r, t } = hits[0]!;
  const out = [`${k.type}: ${t}`];
  const known = new Set([...k.fields.map((x) => x.name), ...BOOKKEEPING]);
  for (const field of k.fields) {
    const v = await read.show(field, r);
    if (v) out.push(`${said(field)}: ${v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}… (cut)` : v}`);
  }
  if (k.type === "requirement") {
    const more = await kernel.invoke<{
      guidance?: string | null;
      userText?: string | null;
      state?: Row;
      mapped?: { refId: string; title: string }[];
    }>("requirements.get", { id: r.id }, actor);
    const extra: [string, unknown][] = [
      ["guidance", more.guidance],
      ["text", more.userText],
      ["implementation_note", more.state?.implementation_note],
      ["exclusion_reason", more.state?.exclusion_reason],
      ["inclusion_reason", more.state?.inclusion_reason],
      ["maps to", more.mapped?.map((m) => `${m.refId} ${m.title}`).join("; ")],
    ];
    for (const [name, v] of extra) if (v) out.push(`${name}: ${oneLine(String(v))}`);
  }
  // Values nobody declared a field for, such as a phishing round's outcome.
  for (const [name, v] of Object.entries(r))
    if (
      !known.has(name) &&
      k.type !== "requirement" &&
      typeof v === "string" &&
      v &&
      !/_?id$/i.test(name) &&
      name !== "title" &&
      v !== t
    )
      out.push(`${name}: ${oneLine(v).slice(0, 500)}`);

  if (allowed(kernel, actor, kernel.ops.get("links.list")) && k.type !== "user") {
    const links = await kernel.invoke<{ type: string; title: string; relation: string }[]>(
      "links.list",
      { type: k.type, id: r.id },
      actor,
    );
    // Links name records of every kind: only those the person may read.
    const mine = links.filter((l) => read.kinds.some((x) => x.type === l.type));
    if (mine.length) out.push("linked to:", ...mine.slice(0, 60).map((l) => `- ${l.type}: ${l.title}`));
  }
  const about: string[] = [];
  for (const other of read.kinds)
    for (const field of other.fields.filter(
      (x) => x.type === "ref" && x.ref === k.type && other.type !== "requirement",
    ))
      for (const o of await read.rowsOf(other)) {
        if (o[field.name] !== r.id) continue;
        const cols = other.fields.filter((x) => x.list && x !== field);
        const values = (await Promise.all(cols.map(async (c) => [said(c), await read.show(c, o)] as const)))
          .filter(([, v]) => v)
          .map(([n, v]) => `${n} ${oneLine(v).slice(0, MAX_CELL)}`);
        about.push(`- ${other.type}: ${other.title(o)}${values.length ? ` (${values.join(", ")})` : ""}`);
      }
  if (about.length)
    out.push(
      "about it:",
      ...about.slice(0, 40),
      ...(about.length > 40 ? [`(${about.length - 40} more: use list_records)`] : []),
    );
  return out.join("\n");
}

async function search(kernel: Kernel, actor: Actor, args: Args): Promise<string> {
  const q = String(args.q ?? "").trim();
  const { results } = await kernel.invoke<{ results: { title: string; type: string; snippet?: string }[] }>(
    "records.search",
    { q, limit: 30 },
    actor,
  );
  if (!results.length) return `Nothing in Fathom holds all of these words: ${q}`;
  return results
    .map((r) => {
      const about = (r.snippet ?? "").split(" · ").slice(1).join(", ");
      return `${r.type}: ${oneLine(r.title)}${about ? ` (${about})` : ""}`;
    })
    .join("\n");
}

/** Ready-made overviews, by the operation that makes them. */
const REPORTS: Record<string, { op: string; about: string }> = {
  overview: { op: "dashboard.get", about: "what needs attention now, key figures" },
  mandatory_documents: { op: "checklist.get", about: "documents ISO 27001 demands and which are missing" },
  management_review: { op: "managementReview.inputs", about: "input for the management review" },
  vulnerabilities: { op: "vulns.summary", about: "watched components and open findings in numbers" },
  phishing_training: { op: "phishing.list", about: "rounds with how many clicked and reported" },
  audit_log: { op: "auditLog.list", about: "who changed what, newest first" },
};

/** JSON without ids, links and whatever is empty: an AI client can use none of it. */
function lean(v: unknown, key = ""): unknown {
  if (v === null || v === "" || v === undefined) return undefined;
  if (/^(id|href|url|sort|module|key|priority|hash|prev_?hash)$|(_id|Id|_by)$/.test(key)) return undefined;
  if (Array.isArray(v)) {
    const a = v.map((x) => lean(x)).filter((x) => x !== undefined);
    return a.length ? a : undefined;
  }
  if (typeof v === "object") {
    const o = Object.entries(v).flatMap(([k, x]) => {
      const y = lean(x, k);
      return y === undefined ? [] : [[k, y] as const];
    });
    return o.length ? Object.fromEntries(o) : undefined;
  }
  return typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? v.slice(0, 16).replace("T", " ") : v;
}

async function report(kernel: Kernel, actor: Actor, args: Args): Promise<string> {
  const name = String(args.name ?? "");
  const r = REPORTS[name];
  const op = r && kernel.ops.get(r.op);
  if (!r || !allowed(kernel, actor, op)) throw new Error(`There is no report "${name}" for this person.`);
  if (name === "overview") {
    const d = await kernel.invoke<{
      actions: { title: string; detail?: string }[];
      metrics: { label: string; value: number }[];
      checklist?: { total: number; satisfied: number };
    }>(r.op, {}, actor);
    return [
      "Needs attention, most urgent first:",
      ...d.actions.slice(0, 25).map((a) => `- ${a.title}${a.detail ? ` (${a.detail})` : ""}`),
      "Figures:",
      ...d.metrics.map((m) => `- ${m.label}: ${m.value}`),
      ...(d.checklist
        ? [`- Mandatory documents in place: ${d.checklist.satisfied} of ${d.checklist.total}`]
        : []),
    ].join("\n");
  }
  if (name === "mandatory_documents") {
    const items = await kernel.invoke<
      { clause: string; title: string; satisfied: boolean; links: { title: string }[] }[]
    >(r.op, {}, actor);
    return items
      .map(
        (i) =>
          `${i.clause} ${i.title}: ${i.satisfied ? i.links.map((l) => l.title).join(", ") || "in place" : "MISSING"}`,
      )
      .join("\n");
  }
  if (name === "audit_log") {
    const rows = await kernel.invoke<
      {
        at: string;
        action: string;
        actorName?: string;
        diff?: Record<string, { from?: unknown; to?: unknown }> | null;
      }[]
    >(r.op, { limit: 50 }, actor);
    const value = (v: unknown) =>
      v === null || v === undefined || v === ""
        ? "nothing"
        : oneLine(typeof v === "object" ? JSON.stringify(v) : String(v)).slice(0, 60);
    return rows
      .map((x) => {
        const diff = Object.entries(x.diff ?? {})
          .filter(([k]) => !/_id$/.test(k))
          .slice(0, 6)
          .map(([k, d]) =>
            d?.from === undefined ? `${k} ${value(d?.to)}` : `${k} ${value(d.from)} → ${value(d.to)}`,
          );
        return `${x.at.slice(0, 16).replace("T", " ")} ${x.actorName ?? "Fathom"}: ${x.action}${diff.length ? ` (${diff.join(", ")})` : ""}`;
      })
      .join("\n");
  }
  const out = await kernel.invoke(r.op, {}, actor);
  return JSON.stringify(lean(out) ?? "Nothing recorded").slice(0, MAX_TEXT);
}

/** Documents kept in another system (a QMS): only with a connector, which most installations do not have. */
const CONNECTOR_TOOLS: Record<string, string> = {
  "connectors.list": "The connected document systems and their ids.",
  "connectors.search": "Search the documents of a connected document system.",
  "connectors.children": "What is in a folder of a connected document system (no folderId: the top).",
  "connectors.document": "One document of a connected document system, with its versions.",
};

export function mcpTools(kernel: Kernel, actor: Actor): McpTool<Actor>[] {
  const annotations = { readOnlyHint: true, openWorldHint: false };
  /** What went wrong in words the model can act on, without the inside of other errors. */
  const tool = (
    name: string,
    title: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    run: (kernel: Kernel, actor: Actor, args: Args) => Promise<string>,
  ): McpTool<Actor> => ({
    name,
    title,
    description,
    inputSchema: { type: "object", properties, ...(required.length ? { required } : {}) },
    annotations,
    call: (args, who) => run(kernel, who, args),
  });

  const types = kindsFor(kernel, actor).map((k) => k.type);
  const reports = Object.entries(REPORTS).filter(([, r]) => allowed(kernel, actor, kernel.ops.get(r.op)));
  const string = { type: "string" };
  const tools = [
    tool(
      "list_records",
      "List, filter and count records",
      `Filter, sort and count records of one type. Answers a table with the exact number of matches, so do not fetch rows to count them.`,
      {
        type: {
          enum: types,
          ...(types.includes("requirement")
            ? {
                description:
                  "requirement: clauses and Annex A controls of ISO 27001 and other frameworks, such as A.8.13; control: the company's own measures",
              }
            : {}),
        },
        where: {
          type: "object",
          description:
            'Field: value, all must hold. People and records by name. E.g. {"owner": "Ann", "status": ["open", "treating"], "inherent_score": ">=15", "due": "<2027-02-01", "treatment_plan": "empty"}; "!x" for not. A wrong field is answered with the fields there are.',
        },
        q: { ...string, description: "Words that must be in the record" },
        count_by: { ...string, description: "Only count, per value of this field (e.g. status, owner)" },
        sort: { ...string, description: 'Field; "-field" for highest or latest first' },
        fields: { type: "array", items: string, description: "Columns, if not the usual ones" },
        limit: { type: "integer", description: `Default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}` },
        offset: { type: "integer" },
      },
      ["type"],
      listRecords,
    ),
    tool(
      "get_record",
      "Everything about one record",
      "One record with all its fields, the records linked to it (a risk's controls, a control's requirements) and those about it (a control's tests, a training's participants, a nonconformity's corrective actions).",
      {
        record: { ...string, description: "Title or reference, e.g. A.8.13 or CVE-2024-1234" },
        type: { enum: types },
      },
      ["record"],
      getRecord,
    ),
    tool(
      "search",
      "Search all records",
      "Find records of any type by words in them, when you do not know the type.",
      { q: string },
      ["q"],
      search,
    ),
    tool(
      "report",
      "Ready-made overviews",
      `Ready-made overviews. ${reports.map(([n, r]) => `${n}: ${r.about}`).join("; ")}.`,
      { name: { enum: reports.map(([n]) => n) } },
      ["name"],
      report,
    ),
  ];
  if (kernel.connectors.list().length)
    for (const [name, description] of Object.entries(CONNECTOR_TOOLS)) {
      const op = kernel.ops.get(name);
      if (!op || !allowed(kernel, actor, op)) continue;
      const params = Object.keys((op.input as { shape?: Record<string, unknown> }).shape ?? {});
      tools.push(
        tool(
          name.replace(".", "_"),
          description,
          description,
          Object.fromEntries(params.map((p) => [p, string])),
          params.filter((p) => !["folderId", "cursor"].includes(p)),
          async (kn, who, args) => JSON.stringify(await kn.invoke(name, args, who)),
        ),
      );
    }
  return tools;
}

/** Said once, when an AI client connects. */
export const MCP_INSTRUCTIONS =
  "Fathom is the company's information security management system: risks, controls, requirements (ISO 27001, NIS2, …), policies, assets, suppliers, incidents, audits, tasks, training and vulnerabilities. Its tools only read. Use list_records to filter or count, get_record for one record and what it is linked to.";
