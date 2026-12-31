// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it } from "vitest";
import { appPath, hrefOf, Link, matchPath, Router, Routes, useLocation, useSearch } from "../src/router.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("paths", () => {
  it("matches patterns and gives their values", () => {
    expect(matchPath("/", "/")).toEqual({});
    expect(matchPath("/risks/:id", "/risks/42/")).toEqual({ id: "42" });
    expect(matchPath("/risks/:id", "/risks")).toBeNull();
    expect(matchPath("/risks/matrix", "/Risks/Matrix")).toEqual({});
  });

  it("translates between paths in the app and addresses, for both kinds", () => {
    const sub = { base: "/isms", hash: false };
    const hash = { base: "", hash: true };
    expect(appPath({ pathname: "/isms/risks", hash: "" }, sub)).toBe("/risks");
    expect(appPath({ pathname: "/isms", hash: "" }, sub)).toBe("/");
    expect(appPath({ pathname: "/ismsx/a", hash: "" }, sub)).toBe("/ismsx/a");
    expect(appPath({ pathname: "/r%C3%A6v", hash: "" }, { base: "", hash: false })).toBe("/ræv");
    expect(appPath({ pathname: "/demo/", hash: "#/risks/1" }, hash)).toBe("/risks/1");
    expect(appPath({ pathname: "/demo/", hash: "" }, hash)).toBe("/");
    expect(hrefOf("/requirements?fw=a", sub)).toBe("/isms/requirements?fw=a");
    expect(hrefOf("/requirements?fw=a", hash)).toBe("?fw=a#/requirements");
  });
});

describe.each([false, true])("navigation (hash: %s)", (hash) => {
  function Page() {
    const [path, navigate] = useLocation();
    const search = useSearch();
    return (
      <>
        <Link href="/risks/7?q=x" className="link">
          Seven
        </Link>
        <button onClick={() => navigate("/")}>Home</button>
        <output>{`${path} ${search}`}</output>
        <Routes
          routes={[{ path: "/" }, { path: "/risks/:id" }]}
          render={(r, p) => <main>{`${r.path} ${p.id ?? ""}`}</main>}
          fallback={<main>none</main>}
        />
      </>
    );
  }
  const div = document.createElement("div");
  document.body.append(div);
  const text = (sel: string) => div.querySelector(sel)!.textContent;
  beforeEach(() => history.replaceState(null, "", "/"));

  it("follows links, buttons and the browser's own steps, and leaves new tabs to the browser", async () => {
    const root = createRoot(div);
    await act(() =>
      root.render(
        <Router hash={hash}>
          <Page />
        </Router>,
      ),
    );
    expect(text("main")).toBe("/ ");
    const link = div.querySelector<HTMLAnchorElement>("a.link")!;
    let left = false;
    window.addEventListener(
      "click",
      (e) => {
        left = !e.defaultPrevented;
        e.preventDefault();
      },
      { once: true },
    );
    await act(() =>
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })),
    );
    expect([left, text("main")]).toEqual([true, "/ "]);

    await act(() => link.click());
    expect(text("main")).toBe("/risks/:id 7");
    expect(text("output")).toBe("/risks/7 q=x");
    expect(link.href).toBe(location.href);

    // As Atrium does it, when it frames the app.
    await act(() => {
      history.replaceState(null, "", hash ? "#/nothing" : "/nothing");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(text("main")).toBe("none");
    await act(() => div.querySelector("button")!.click());
    expect(text("main")).toBe("/ ");
    await act(() => root.unmount());
  });
});
