/**
 * In-process SeedDMS REST API mock built from recorded-style fixtures, so CI never needs a real SeedDMS.
 * Mirrors the response envelope { success, message, data } and the session-cookie login.
 */
export interface MockDoc {
  id: number;
  folder: number;
  name: string;
  comment?: string;
  keywords?: string;
  versions: {
    version: number;
    date: string;
    mimetype: string;
    origfilename: string;
    comment?: string;
    status?: number;
    content: Uint8Array | string;
  }[];
}

export interface MockFolder {
  id: number;
  parent: number | null;
  name: string;
}

export interface SeedDmsMockState {
  folders: MockFolder[];
  docs: MockDoc[];
  user: string;
  pass: string;
  /** Count requests per path (for cache tests). */
  hits: Map<string, number>;
}

export function defaultMockState(): SeedDmsMockState {
  const enc = (s: string) => new TextEncoder().encode(s);
  return {
    user: "isms-reader",
    pass: "secret-pass",
    hits: new Map(),
    folders: [
      { id: 1, parent: null, name: "DMS" },
      { id: 10, parent: 1, name: "QMS" },
      { id: 11, parent: 10, name: "SOPs" },
      { id: 20, parent: 1, name: "HR (not allowlisted)" },
    ],
    docs: [
      {
        id: 501,
        folder: 11,
        name: "SOP-004 Document Control",
        keywords: "7.5 4.2.4",
        versions: [
          {
            version: 1,
            date: "2025-01-10 10:00:00",
            mimetype: "application/pdf",
            origfilename: "sop-004-v1.pdf",
            status: -2,
            content: enc("%PDF-1.4 v1"),
          },
          {
            version: 2,
            date: "2026-02-10 10:00:00",
            mimetype: "application/pdf",
            origfilename: "sop-004-v2.pdf",
            status: 2,
            content: enc("%PDF-1.4 v2"),
          },
        ],
      },
      {
        id: 502,
        folder: 11,
        name: "SOP-011 CAPA",
        versions: [
          {
            version: 1,
            date: "2025-05-01 09:00:00",
            mimetype: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            origfilename: "sop-011.docx",
            status: 2,
            content: enc("PK docx bytes"),
          },
        ],
      },
      {
        id: 503,
        folder: 10,
        name: "Quality Manual",
        versions: [
          {
            version: 7,
            date: "2026-03-01 08:00:00",
            mimetype: "application/pdf",
            origfilename: "qm.pdf",
            status: 2,
            content: enc("%PDF-1.4 qm"),
          },
        ],
      },
      {
        id: 900,
        folder: 20,
        name: "Salary list",
        versions: [
          {
            version: 1,
            date: "2026-01-01 08:00:00",
            mimetype: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            origfilename: "salaries.xlsx",
            status: 2,
            content: enc("secret"),
          },
        ],
      },
    ],
  };
}

export function createSeedDmsMock(state: SeedDmsMockState = defaultMockState()): {
  fetch: typeof fetch;
  state: SeedDmsMockState;
} {
  const sessions = new Set<string>();
  const ok = (data: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify({ success: true, message: "", data }), {
      status: 200,
      headers: { "content-type": "application/json", ...headers },
    });
  const fail = (status: number, message: string) =>
    new Response(JSON.stringify({ success: false, message, data: null }), {
      status,
      headers: { "content-type": "application/json" },
    });
  const docData = (d: MockDoc) => {
    const lc = d.versions[d.versions.length - 1]!;
    return {
      type: "document",
      id: d.id,
      name: d.name,
      comment: d.comment ?? "",
      keywords: d.keywords ?? "",
      date: d.versions[0]!.date,
      mimetype: lc.mimetype,
      version: lc.version,
      version_date: lc.date,
      size: typeof lc.content === "string" ? lc.content.length : lc.content.byteLength,
      status: lc.status ?? 2,
      ownerid: 1,
    };
  };
  const file = (v: MockDoc["versions"][number]) =>
    new Response(v.content as BodyInit, {
      status: 200,
      headers: {
        "content-type": v.mimetype,
        "content-disposition": `attachment; filename="${v.origfilename}"`,
      },
    });

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname.replace(/^.*\/restapi\/index\.php/, "");
    state.hits.set(path, (state.hits.get(path) ?? 0) + 1);
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "POST" && path === "/login") {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("user") !== state.user || form.get("pass") !== state.pass)
        return fail(403, "Login failed");
      const sid = `s${Math.random().toString(36).slice(2)}`;
      sessions.add(sid);
      return ok({ id: 7, login: state.user }, { "set-cookie": `mydms_session=${sid}; path=/; HttpOnly` });
    }
    const cookie = new Headers(init?.headers).get("cookie") ?? "";
    const sid = /mydms_session=([^;]+)/.exec(cookie)?.[1];
    if (!sid || !sessions.has(sid)) return fail(403, "Not logged in");
    let m: RegExpExecArray | null;
    if ((m = /^\/folder\/(\d+)\/children$/.exec(path))) {
      const id = Number(m[1]);
      if (!state.folders.some((f) => f.id === id)) return fail(404, "No such folder");
      return ok([
        ...state.folders
          .filter((f) => f.parent === id)
          .map((f) => ({ type: "folder", id: f.id, name: f.name, comment: "", date: "2025-01-01 00:00:00" })),
        ...state.docs.filter((d) => d.folder === id).map(docData),
      ]);
    }
    if ((m = /^\/folder\/(\d+)\/path$/.exec(path))) {
      const chain = [];
      let f = state.folders.find((x) => x.id === Number(m![1]));
      while (f) {
        chain.unshift({ id: f.id, name: f.name });
        f = state.folders.find((x) => x.id === f!.parent);
      }
      return ok(chain);
    }
    if ((m = /^\/document\/(\d+)$/.exec(path))) {
      const d = state.docs.find((x) => x.id === Number(m![1]));
      return d ? ok(docData(d)) : fail(404, "No such document");
    }
    if ((m = /^\/document\/(\d+)\/versions$/.exec(path))) {
      const d = state.docs.find((x) => x.id === Number(m![1]));
      return d
        ? ok(
            d.versions.map((v) => ({
              version: v.version,
              date: v.date,
              mimetype: v.mimetype,
              origfilename: v.origfilename,
              comment: v.comment ?? "",
              status: v.status ?? 2,
            })),
          )
        : fail(404, "No such document");
    }
    if ((m = /^\/document\/(\d+)\/content$/.exec(path))) {
      const d = state.docs.find((x) => x.id === Number(m![1]));
      return d ? file(d.versions[d.versions.length - 1]!) : fail(404, "No such document");
    }
    if ((m = /^\/document\/(\d+)\/version\/(\d+)$/.exec(path))) {
      const d = state.docs.find((x) => x.id === Number(m![1]));
      const v = d?.versions.find((x) => x.version === Number(m![2]));
      return v ? file(v) : fail(404, "No such version");
    }
    return fail(404, `No route ${path}`);
  }) as typeof fetch;
  return { fetch: mockFetch, state };
}
