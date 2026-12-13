import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { tableView, type TableView } from "@/layout/search";
import { makeRouter } from "@/router";
import { ActivitySection } from "./Activity";
import { ProblemsSection } from "./Problems";
import exceptions from "./testdata/exceptions.json";
import records from "./testdata/trading-records.json";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

/** Harness keeps the section's view in state, as the router keeps it in the URL. */
function Harness({ section: Section, everySeconds, initial }: { section: typeof ActivitySection; everySeconds: number; initial?: TableView }) {
  const [view, setView] = useState<TableView>(initial ?? {});
  return <Section everySeconds={everySeconds} view={view} setView={(patch) => setView((v) => tableView({ ...v, ...patch }))} />;
}

function renderSection(section: typeof ActivitySection, everySeconds: number, initial?: TableView) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness section={section} everySeconds={everySeconds} initial={initial} />
    </QueryClientProvider>,
  );
}

describe("System › Problems", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("reads the recorded problems and says the list is cut at 100", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(exceptions)));
    renderSection(ProblemsSection, 15);
    expect(await screen.findByText("daily bars stale")).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/v1/exceptions?limit=100");
    expect(screen.getByText("These are 100 of the recorded problems. The rest are in Records.")).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Seen", "State", "Problem", "Part"]);
    expect(screen.getByText("7 rows")).toBeTruthy();
  });

  it("opens a closed problem to its whole record", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(exceptions)));
    renderSection(ProblemsSection, 15, { row: "exc-resolved-new" });
    const detail = await screen.findByRole("region", { name: "quote stale" });
    expect(within(detail).getByText("terminal outcome")).toBeTruthy();
    expect(within(detail).getByText("recovered")).toBeTruthy();
    expect(within(detail).getByText("resolved at")).toBeTruthy();
  });

  it("says when nothing was recorded, and offers no recheck", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...exceptions, items: [], has_more: false })));
    renderSection(ProblemsSection, 15);
    expect(await screen.findByText("No problem has been recorded.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /recheck/i })).toBeNull();
  });
});

describe("System › Data", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {}); // jsdom has no scrolling; the router resets it on navigation
    vi.stubGlobal("fetch", vi.fn(async () => json(records)));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderData() {
    const router = makeRouter(createMemoryHistory({ initialEntries: ["/system/data"] }));
    render(<App router={router} queryClient={new QueryClient()} />);
    return router;
  }

  it("reads the trading records, shows the cash rates and links each stock to its page", async () => {
    renderData();
    const spy = await screen.findByRole("link", { name: "SPY" });
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/v1/trading-records");
    expect(spy.getAttribute("href")).toBe("/stocks/SPY");
    expect(screen.getByRole("link", { name: "BRK.B" }).getAttribute("href")).toBe("/stocks/BRK.B");
    const rate = (series: string) => screen.getByText(new RegExp(`^Cash rate ${series}:`)).closest("p")?.textContent;
    expect(rate("DTB3")).toBe("Cash rate DTB3: 3.6% on 2026-12-10 (1.3K days)");
    expect(rate("SOFR")).toBe("Cash rate SOFR: 3.65% on 2026-12-11 (1 day)");
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Stock", "Days", "From", "To", "Actions"]); // the last is each row's menu, for the keys w and t
  });

  it("opens the stock page when the row is pressed, not a detail", async () => {
    const router = renderData();
    const row = (await screen.findByRole("link", { name: "ACHR" })).closest("tr")!;
    fireEvent.keyDown(row, { key: "Enter" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/ACHR"));
  });

  it("opens the stock page with Enter on the row under the cursor", async () => {
    const router = renderData();
    const row = (await screen.findByRole("link", { name: "ACHR" })).closest("tr")!;
    row.focus(); // the focused row becomes the cursor, and Enter is the section's key
    await waitFor(() => expect(row.dataset.cursor).toBeDefined());
    fireEvent.keyDown(row, { key: "Enter" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/ACHR"));
    expect(router.state.location.search).toEqual({});
  });

  it("follows the link once when the link itself is pressed", async () => {
    const router = renderData();
    const navigate = vi.spyOn(router, "navigate");
    fireEvent.click(await screen.findByRole("link", { name: "QQQ" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/QQQ"));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("sorts the days as numbers", async () => {
    renderData();
    await screen.findByRole("link", { name: "SPY" });
    fireEvent.click(screen.getByRole("button", { name: /^Days/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Days/ }));
    await waitFor(() => expect(screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["SPY", "ACHR", "BRK.B", "QQQ"]));
  });
});

// Activity.

type Item = { sequence: number; event: { id: string; kind: string; observation_id: string; at: string } };
const events = (through: number): Item[] =>
  Array.from({ length: through }, (_, i) => ({
    sequence: i + 1,
    event: { id: `ev-${i + 1}`, kind: "tick.fired", observation_id: `obs-${i + 1}`, at: new Date(Date.UTC(2026, 11, 12, 20, 0, i)).toISOString() },
  }));

/** serve answers /v1/activity the way the service does: through is the
 * newest sequence, and a page holds the events after `after` up to it. */
function serve(state: { through: number }) {
  return vi.fn(async (url: string) => {
    const q = new URL(url, "http://x").searchParams;
    const through = state.through;
    if (q.get("limit") === "1") return json({ mode: "paper", through, next_after: through, has_more: false, items: events(through).slice(-1) });
    const after = Number(q.get("after"));
    return json({ mode: "paper", through, next_after: through, has_more: false, items: events(through).filter((e) => e.sequence > after && e.sequence <= Number(q.get("through"))) });
  });
}

const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON() {} }) as DOMRect;

/** layout gives rows 20 px each, in jsdom, which has no layout of its own. */
function layout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName !== "TR" || this.parentElement?.tagName !== "TBODY") return rect(0, 0);
    const scroller = this.closest(".overflow-auto") as HTMLElement;
    return rect(Array.prototype.indexOf.call(this.parentElement.children, this) * 20 - scroller.scrollTop, 20);
  });
}

const keys = () => Array.from(document.querySelectorAll("tbody tr")).map((r) => (r as HTMLElement).dataset.key);
const scroller = () => document.querySelector(".overflow-auto") as HTMLElement;

describe("System › Activity", () => {
  const state = { through: 40 };
  beforeEach(() => {
    state.through = 40;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", serve(state));
    layout();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const readAgain = () => act(() => vi.advanceTimersByTimeAsync(5100));

  it("reads again every 5 seconds, and not before", async () => {
    renderSection(ActivitySection, 5);
    await screen.findByText("40 rows");
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual(["/v1/activity?limit=1", "/v1/activity?limit=100&after=0&through=40"]);
    await act(() => vi.advanceTimersByTimeAsync(4500));
    expect(fetch).toHaveBeenCalledTimes(2);
    state.through = 41;
    await act(() => vi.advanceTimersByTimeAsync(700));
    await screen.findByText("41 rows");
    expect(vi.mocked(fetch).mock.calls.slice(2).map((c) => c[0])).toEqual(["/v1/activity?limit=1", "/v1/activity?limit=100&after=0&through=41"]);
    expect(keys()[0]).toBe("41");
  });

  it("asks for the last 100 events once the history is longer", async () => {
    state.through = 250;
    renderSection(ActivitySection, 5);
    await screen.findByText("100 rows");
    expect(vi.mocked(fetch).mock.calls[1][0]).toBe("/v1/activity?limit=100&after=150&through=250");
    expect(keys()[0]).toBe("250");
    expect(keys().at(-1)).toBe("151");
  });

  it("keeps the open row, the filter and the scroll position when new rows arrive", async () => {
    renderSection(ActivitySection, 5);
    await screen.findByText("40 rows");
    const box = scroller();
    Object.defineProperty(box, "scrollTop", { configurable: true, writable: true, value: 0 });
    expect(keys().slice(0, 3)).toEqual(["40", "39", "38"]);

    // The reader types a filter, opens an event and scrolls ten rows down.
    fireEvent.change(screen.getByLabelText("Filter rows"), { target: { value: "tick" } });
    fireEvent.click(document.querySelector('tr[data-key="25"]')!);
    expect(await screen.findByRole("region", { name: "tick fired" })).toBeTruthy();
    box.scrollTop = 200; // row 30 is now at the top
    fireEvent.scroll(box);

    // Three events arrive.
    state.through = 43;
    await readAgain();
    await screen.findByText("43 of 43");

    expect(scroller()).toBe(box); // the table was not replaced
    expect(keys().slice(0, 4)).toEqual(["43", "42", "41", "40"]);
    expect((screen.getByLabelText("Filter rows") as HTMLInputElement).value).toBe("tick");
    expect(screen.getByRole("region", { name: "tick fired" })).toBeTruthy();
    expect(document.querySelector('tr[data-key="25"]')?.getAttribute("data-state")).toBe("selected");
    // Row 30 is where it was: three rows of 20 px went in above it.
    expect(box.scrollTop).toBe(260);
    expect(document.querySelector('tr[data-key="30"]')!.getBoundingClientRect().top).toBe(0);
  });

  it("shows new rows at the top to a reader who has not scrolled", async () => {
    renderSection(ActivitySection, 5);
    await screen.findByText("40 rows");
    Object.defineProperty(scroller(), "scrollTop", { configurable: true, writable: true, value: 0 });
    state.through = 42;
    await readAgain();
    await screen.findByText("42 rows");
    expect(scroller().scrollTop).toBe(0);
    expect(keys().slice(0, 2)).toEqual(["42", "41"]);
  });

  it("does not move a reader who sorts the table", async () => {
    renderSection(ActivitySection, 5);
    await screen.findByText("40 rows");
    const box = scroller();
    Object.defineProperty(box, "scrollTop", { configurable: true, writable: true, value: 200 });
    fireEvent.scroll(box);
    fireEvent.click(screen.getByRole("button", { name: /^Number/ }));
    expect(box.scrollTop).toBe(200);
  });

  it("says the row an open event was in is gone once it leaves the 100 shown", async () => {
    state.through = 100;
    renderSection(ActivitySection, 5, { row: "3" });
    await screen.findByRole("region", { name: "tick fired" });
    state.through = 110;
    await readAgain();
    expect(await screen.findByText("This section has no row “3” now.")).toBeTruthy();
  });
});
