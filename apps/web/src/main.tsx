import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiProvider, BrandingProvider } from "@fathom/ui";
import type { ApiClient } from "@fathom/core";
import "./styles.css";
import { initI18n } from "./i18n";
import { App } from "./App";
import { connectAtriumFrame } from "./lib/atrium-frame";

// Inside Atrium: change pages in place when Atrium's menu is used, and tell Atrium where we are.
connectAtriumFrame();
const root = createRoot(document.getElementById("root")!);
const splash = (msg: string) =>
  root.render(
    <div className="flex h-full items-center justify-center p-6 text-center">
      <div>
        <div className="mx-auto mb-4 size-8 animate-spin rounded-full border-2 border-line border-t-accent-600" />
        <p className="text-sm text-ink-muted">{msg}</p>
      </div>
    </div>,
  );

async function boot() {
  initI18n();
  splash(`Starting ${document.title || "Fathom"}…`);
  let client: ApiClient;
  if (import.meta.env.VITE_RUNTIME === "local") {
    const { LocalApiClient } = await import("./runtime/local");
    client = await LocalApiClient.create(splash);
  } else {
    const { HttpApiClient } = await import("./runtime/http");
    client = await HttpApiClient.create();
  }
  const qc = new QueryClient({
    defaultOptions: {
      queries: {
        retry: (n, e) => n < 1 && !(e as { status?: number }).status,
        refetchOnWindowFocus: client.runtime === "server",
        staleTime: 5_000,
      },
    },
  });
  root.render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <ApiProvider client={client}>
          <BrandingProvider>
            <App />
          </BrandingProvider>
        </ApiProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

boot().catch((e: Error) => {
  root.render(
    <div
      role="alert"
      className="mx-auto mt-24 max-w-lg rounded-lg border border-red-300 bg-red-50 p-6 text-sm text-red-900"
    >
      <h1 className="mb-2 text-base font-semibold">{document.title || "Fathom"} could not start</h1>
      <p>{e.message}</p>
    </div>,
  );
});
