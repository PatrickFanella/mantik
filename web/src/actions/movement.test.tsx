// The terminal app's movement keys (#378), on System › Health: tabs,
// sections, the row cursor, opening and closing a row, sorting, reading
// again and going to a stock.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import operations from "@/sections/testdata/operations.json";
import { sectionActions } from "./registry";
import type { ActionContext } from "./types";

const ran = vi.fn<(key: string, ctx: ActionContext) => void>();

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

/** press sends a key to the focused element and reports whether the app
 * left it to the browser (true) or handled it (false). */
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key, ...init });
const rows = () => screen.getAllByRole("row").slice(1) as HTMLElement[];
const cursor = () => rows().findIndex((r) => r.dataset.cursor !== undefined);
const focused = () => rows().indexOf(document.activeElement as HTMLElement);
const notice = () => screen.getByRole("status").textContent;

async function health(url = "/system/health") {
  const router = renderAt(url);
  await screen.findAllByText("Market scan"); // in the table, and in the opened row's heading
  return router;
}

// jsdom does not scroll: these record what would have.
const scrolled = vi.fn();
const scrollBy = vi.fn();
const native = { scrollIntoView: Element.prototype.scrollIntoView, scrollBy: Element.prototype.scrollBy };

describe("movement keys", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = scrolled;
    Element.prototype.scrollBy = scrollBy;
  });
  afterAll(() => {
    Object.assign(Element.prototype, native);
  });
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    // Only System › Health's read is answered. The other sections a key opens
    // get a refusal, not an answer they would mistake for their own.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input) === "/v1/operations"
          ? new Response(JSON.stringify(operations), { headers: { "Content-Type": "application/json" } })
          : new Response(JSON.stringify({ error: "not in this test", code: "not_found" }), { status: 404, headers: { "Content-Type": "application/json" } }),
      ),
    );
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    delete sectionActions["system/health"];
    cleanup();
    ran.mockReset();
    scrolled.mockReset();
    scrollBy.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("opens a tab by its number, and keeps the open tab on its section", async () => {
    const router = renderAt("/research/theories");
    await screen.findByText(/is not in the web app yet/);
    expect(press("6")).toBe(false); // Research is the sixth tab
    expect(router.state.location.pathname).toBe("/research/theories");
    press("5");
    await waitFor(() => expect(router.state.location.pathname).toBe("/trading/windows"));
    press("9");
    await waitFor(() => expect(router.state.location.pathname).toBe("/records/lists"));
    press("1");
    await waitFor(() => expect(router.state.location.pathname).toBe("/home/home"));
    expect(press("0")).toBe(true);
  });

  it("moves to the next or previous section with l, ], Right, h, [ and Left, wrapping round", async () => {
    const router = await health();
    const at = (path: string) => waitFor(() => expect(router.state.location.pathname).toBe(path));
    press("l");
    await at("/system/problems");
    press("]");
    await at("/system/services");
    press("ArrowRight");
    await at("/system/data");
    press("ArrowLeft");
    await at("/system/services");
    press("[");
    await at("/system/problems");
    press("h");
    await at("/system/health");
    press("h");
    await at("/system/activity");
    press("l");
    await at("/system/health");

    // Home has one section, so the keys are left to the browser there.
    press("1");
    await at("/home/home");
    expect(press("l")).toBe(true);
    expect(press("ArrowLeft")).toBe(true);
  });

  it("moves the row cursor with j, k, Down and Up, with the focus on it and in view", async () => {
    await health();
    expect(cursor()).toBe(-1); // none until a key or the focus puts it on a row
    press("j");
    expect(cursor()).toBe(0);
    expect(focused()).toBe(0);
    expect(scrolled).toHaveBeenLastCalledWith({ block: "nearest" });
    expect(scrolled.mock.contexts.at(-1)).toBe(rows()[0]);
    press("j");
    press("ArrowDown");
    expect(cursor()).toBe(2);
    expect(focused()).toBe(2);
    press("k");
    press("ArrowUp");
    press("k"); // the first row stops it, as in the terminal app
    expect(cursor()).toBe(0);
    expect(focused()).toBe(0);
  });

  it("puts the cursor on a row that gets the focus, by Tab or a press", async () => {
    await health();
    act(() => rows()[4].focus());
    expect(cursor()).toBe(4);
    press("j");
    expect(cursor()).toBe(5);
    expect(focused()).toBe(5);
    act(() => rows()[2].focus()); // a press focuses the row in a browser
    expect(cursor()).toBe(2);
  });

  it("moves a page with PgDn, PgUp, Ctrl+D, Ctrl+U and Space, and to the ends with Home, End and G", async () => {
    // A list 132 px high with a 32 px heading and 20 px rows shows 5 rows.
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(132);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "THEAD" ? 32 : 20;
    });
    await health();
    const last = rows().length - 1;
    expect(last).toBe(10);
    const after = (key: string, init: KeyboardEventInit = {}) => {
      expect(press(key, init)).toBe(false);
      return cursor();
    };
    expect(after("Home")).toBe(0);
    expect(after("PageDown")).toBe(5);
    expect(after("d", { ctrlKey: true })).toBe(10);
    expect(after("PageUp")).toBe(5);
    expect(after("u", { ctrlKey: true })).toBe(0);
    expect(after(" ")).toBe(5);
    expect(after(" ")).toBe(last);
    expect(after("Home")).toBe(0);
    expect(after("End")).toBe(last);
    expect(after("Home")).toBe(0);
    expect(after("G")).toBe(last);
    expect(focused()).toBe(last);
  });

  it("opens the row under the cursor on Enter; Esc and Backspace close it, then clear the filter", async () => {
    const router = await health("/system/health?q=a");
    press("j");
    press("j");
    const key = rows()[1].dataset.key!;
    press("Enter");
    await waitFor(() => expect(router.state.location.href).toBe(`/system/health?${new URLSearchParams({ q: "a", row: key })}`));
    expect(await screen.findByRole("complementary", { name: "Opened row" })).toBeTruthy();

    press("Escape");
    await waitFor(() => expect(router.state.location.href).toBe("/system/health?q=a"));
    expect(cursor()).toBe(1); // the cursor stays on the row that was open
    press("Escape");
    await waitFor(() => expect(router.state.location.href).toBe("/system/health"));
    expect(press("Escape")).toBe(true); // nothing left to close

    press("Enter");
    await waitFor(() => expect(router.state.location.href).toBe(`/system/health?${new URLSearchParams({ row: key })}`));
    press("Backspace");
    await waitFor(() => expect(router.state.location.href).toBe("/system/health"));
  });

  it("starts the cursor on the opened row, moves the opened row with it, and acts on the opened row", async () => {
    sectionActions["system/health"] = [{ key: "t", label: "test this part", needsRow: true, run: (ctx) => ran("t", ctx) }];
    const router = await health("/system/health?row=market_scan");
    const open = rows().findIndex((r) => r.dataset.key === "market_scan");
    expect(cursor()).toBe(open);
    press("t");
    expect(ran.mock.calls[0][1].row?.key).toBe("market_scan");
    press("j");
    const next = rows()[open + 1].dataset.key!;
    await waitFor(() => expect(router.state.location.href).toBe(`/system/health?${new URLSearchParams({ row: next })}`));
    press("t");
    expect(ran.mock.calls[1][1].row?.key).toBe(next);
  });

  it("acts on the opened row when the focus is on another row", async () => {
    sectionActions["system/health"] = [{ key: "t", label: "test this part", needsRow: true, run: (ctx) => ran("t", ctx) }];
    await health("/system/health?row=market_scan");
    const other = rows().find((r) => r.dataset.key !== "market_scan")!;
    act(() => other.focus());
    press("t");
    expect(ran.mock.calls[0][1].row?.key).toBe("market_scan");
  });

  it("scrolls the opened row with J, K, Shift+Down and Shift+Up", async () => {
    await health();
    expect(press("J")).toBe(true); // no row is open
    cleanup();
    await health("/system/health?row=market_scan");
    const aside = await screen.findByRole("complementary", { name: "Opened row" });
    for (const [key, init, top] of [
      ["J", {}, 60],
      ["ArrowDown", { shiftKey: true }, 60],
      ["K", {}, -60],
      ["ArrowUp", { shiftKey: true }, -60],
    ] as const) {
      expect(press(key, init)).toBe(false);
      expect(scrollBy).toHaveBeenLastCalledWith({ top });
      expect(scrollBy.mock.contexts.at(-1)).toBe(aside);
    }
    expect(cursor()).toBe(rows().findIndex((r) => r.dataset.key === "market_scan")); // the cursor stays
  });

  it("sorts by the next column on s and reverses on S, keeping the sort in the URL", async () => {
    const router = await health();
    const at = (href: string) => waitFor(() => expect(router.state.location.href).toBe(href));
    press("S");
    expect(notice()).toBe("In the original order.");
    expect(router.state.location.href).toBe("/system/health");
    press("s");
    await at("/system/health?sort=part");
    expect(notice()).toBe("Sorted by part.");
    expect(screen.getByRole("columnheader", { name: /Part/ }).getAttribute("aria-sort")).toBe("ascending");
    press("S");
    await at("/system/health?sort=part&desc=1");
    expect(notice()).toBe("Sorted by part, largest first.");
    press("s");
    await at("/system/health?sort=state");
    press("s");
    await at("/system/health?sort=why");
    press("s");
    await at("/system/health?sort=last");
    expect(notice()).toBe("Sorted by last worked.");
    press("s");
    await at("/system/health");
    expect(notice()).toBe("In the original order.");
  });

  it("reads the section again now on r", async () => {
    await health();
    const reads = vi.mocked(fetch).mock.calls.length;
    expect(press("r")).toBe(false);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBe(reads + 1));
  });

  it("asks for a symbol on g and opens its stock page", async () => {
    const router = await health();
    press("g");
    const box = await screen.findByRole("dialog", { name: "Go to a stock" });
    const input = within(box).getByLabelText("Stock");
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: "achr spy" } });
    fireEvent.click(within(box).getByRole("button", { name: "Go" }));
    expect(within(box).getByRole("alert").textContent).toBe("Type one stock symbol, for example AAPL.");
    fireEvent.change(input, { target: { value: "$achr" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/ACHR"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets a section's action win over a movement key with the same letter", async () => {
    sectionActions["system/health"] = [
      { key: "j", label: "join", needsRow: false, run: (ctx) => ran("j", ctx) },
      { key: "s", label: "start", needsRow: false, run: (ctx) => ran("s", ctx) },
    ];
    const router = await health();
    press("j");
    press("s");
    expect(ran.mock.calls.map((c) => c[0])).toEqual(["j", "s"]);
    expect(cursor()).toBe(-1);
    expect(router.state.location.href).toBe("/system/health");
    press("k"); // a key the section does not take still moves
    expect(cursor()).toBe(0);
  });

  it("does nothing in a text field or with Alt or Meta held, and with Ctrl only for Ctrl+U and Ctrl+D", async () => {
    const router = await health("/system/health?q=a");
    const filter = screen.getByLabelText("Filter rows");
    filter.focus();
    for (const key of ["j", "ArrowDown", "End", "Enter", "l", "2", "g", "s", "r", " ", "Backspace"]) press(key, {}, filter);
    for (const init of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }]) {
      for (const key of ["j", "l", "2", "End", "ArrowDown"]) expect(press(key, init, document.body)).toBe(true);
    }
    press("d", { metaKey: true }, document.body);
    expect(cursor()).toBe(-1);
    expect(router.state.location.href).toBe("/system/health?q=a");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(press("d", { ctrlKey: true }, document.body)).toBe(false);
    expect(cursor()).toBeGreaterThan(0);
  });

  it("leaves Tab and Shift+Tab to the browser", async () => {
    await health();
    rows()[0].focus();
    expect(press("Tab")).toBe(true);
    expect(press("Tab", { shiftKey: true })).toBe(true);
  });

  it("lists the movement keys on ?", async () => {
    await health();
    press("?");
    const box = await screen.findByRole("dialog", { name: "Keys" });
    const terms = Array.from(box.querySelectorAll("dt")).map((e) => e.textContent);
    expect(terms).toEqual(
      expect.arrayContaining(["1 to 9", "h l  ← →  [ ]", "j k  ↑ ↓", "pgup pgdn  ctrl+u ctrl+d  space", "home  end G", "enter", "esc  backspace", "J K  shift+↓ shift+↑", "s  S", "r", "g", "tab  shift+tab"]),
    );
  });
});
