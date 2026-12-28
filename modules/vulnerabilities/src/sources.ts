/**
 * Where component inventories come from automatically: an architecture tool that knows what each
 * service runs. Injected by the runtime as kernel service "sbomSource" (see ADR-014).
 */

/** One landscape's SBOM (CycloneDX JSON). */
export interface SourcedSbom {
  /** Stable id of the landscape at the source. */
  id: string;
  name: string;
  sbom: unknown;
}

export interface SbomSource {
  /** Short name, used as the components' origin ("archlens"). */
  readonly id: string;
  /** Shown to people, e.g. "archlens (https://arch.example.com)". */
  readonly name: string;
  /** Base URL of the source's web app, to link back to it; null when there is none. */
  readonly url: string | null;
  /**
   * The SBOMs to import. A landscape that could not be read is left out (and named in
   * `errors`), so its components are not marked as gone.
   */
  fetch(): Promise<{ sboms: SourcedSbom[]; errors: string[] }>;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * An archlens server (https://github.com/Wufferman/archlens). Reads `/api/landscapes` and each
 * landscape's `/api/landscapes/:id/sbom`, which archlens builds from the GitHub/Gitea code linked
 * to each app (lockfiles, Dockerfiles, compose and Kubernetes files) and from versioned technology
 * tags. Only the configured host is contacted; redirects are refused.
 */
export class ArchlensSource implements SbomSource {
  readonly id = "archlens";
  readonly name: string;
  readonly url: string;
  private readonly f: FetchFn;
  constructor(
    private readonly opts: {
      url: string;
      token?: string | null;
      landscapes?: string[];
      fetch?: FetchFn;
      timeoutMs?: number;
    },
  ) {
    this.url = opts.url.replace(/\/+$/, "");
    this.name = `archlens (${new URL(this.url).host})`;
    const base = opts.fetch ?? ((u, i) => fetch(u, i));
    const timeout = opts.timeoutMs ?? 120_000;
    const origin = new URL(this.url).origin;
    this.f = (u, i) => {
      if (new URL(u).origin !== origin) throw new Error(`archlens host not allowed: ${new URL(u).host}`);
      const headers: Record<string, string> = { accept: "application/json" };
      if (opts.token) headers.authorization = `Bearer ${opts.token}`;
      return base(u, { ...i, headers, signal: AbortSignal.timeout(timeout), redirect: "error" });
    };
  }

  private async json<T>(path: string): Promise<T> {
    const res = await this.f(`${this.url}${path}`);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(`archlens ${path} answered ${res.status}${body?.message ? `: ${body.message}` : ""}`);
    }
    return (await res.json()) as T;
  }

  async fetch(): Promise<{ sboms: SourcedSbom[]; errors: string[] }> {
    const all = await this.json<{ id: string; name: string }[]>("/api/landscapes");
    const wanted = this.opts.landscapes?.length
      ? all.filter((l) => this.opts.landscapes!.includes(l.id) || this.opts.landscapes!.includes(l.name))
      : all;
    const sboms: SourcedSbom[] = [];
    const errors: string[] = [];
    for (const l of wanted) {
      try {
        sboms.push({
          id: l.id,
          name: l.name,
          sbom: await this.json(`/api/landscapes/${encodeURIComponent(l.id)}/sbom`),
        });
      } catch (e) {
        errors.push(`${l.name}: ${(e as Error).message}`);
      }
    }
    return { sboms, errors };
  }
}

/** A fixed landscape for the browser demo and tests, in the shape archlens publishes. */
export class DemoSbomSource implements SbomSource {
  readonly id = "archlens";
  readonly name = "archlens (demo landscape)";
  readonly url = null;
  static readonly LANDSCAPE = "Audiometrics platform";
  async fetch() {
    const obj = (id: string, name: string, type: string, evidence: string) => [
      { name: "archlens:object-id", value: id },
      { name: "archlens:object-name", value: name },
      { name: "archlens:object-type", value: type },
      { name: "archlens:evidence", value: evidence },
    ];
    const sbom = {
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      version: 1,
      metadata: { component: { type: "application", name: DemoSbomSource.LANDSCAPE } },
      components: [
        {
          type: "library",
          group: "@audiometrics",
          name: "fitting-ui",
          version: "2.3.0",
          purl: "pkg:npm/%40audiometrics/fitting-ui@2.3.0",
          properties: obj("demo-portal", "Fitting portal", "app", "audiometrics/portal package-lock.json"),
        },
        {
          type: "library",
          name: "lodash",
          version: "4.17.20",
          purl: "pkg:npm/lodash@4.17.20",
          properties: obj("demo-portal", "Fitting portal", "app", "audiometrics/portal package-lock.json"),
        },
        {
          type: "container",
          group: "library",
          name: "node",
          version: "22.11.0",
          purl: "pkg:docker/library/node@22.11.0",
          cpe: "cpe:2.3:a:nodejs:node.js:22.11.0:*:*:*:*:*:*:*",
          properties: obj("demo-portal", "Fitting portal", "app", "audiometrics/portal Dockerfile:1"),
        },
        {
          type: "container",
          group: "library",
          name: "postgres",
          version: "16.2",
          purl: "pkg:docker/library/postgres@16.2",
          cpe: "cpe:2.3:a:postgresql:postgresql:16.2:*:*:*:*:*:*:*",
          properties: obj("demo-db", "Patient records DB", "store", "audiometrics/portal compose.yaml:12"),
        },
      ],
    };
    return {
      sboms: [{ id: "demo-landscape", name: DemoSbomSource.LANDSCAPE, sbom }],
      errors: [] as string[],
    };
  }
}
