import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import recordsInput from "./testdata/research-records-input.json";
import tradingInput from "./testdata/trading-input.json";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const answerOf = (name: string) => recordsInput.lists.find((c) => c.name === name)?.answer;

const answers: Record<string, unknown> = {
  "/v1/cases": answerOf("cases"),
  "/v1/news-cases": answerOf("news cases"),
  "/v1/hypotheses": answerOf("questions"),
  "/v1/library": answerOf("methods"),
  "/v1/trading-records": { ...tradingInput.records, trials: recordsInput.trials },
  "/api/record-lists": { lists: [{ title: "Research cases", path: "/v1/cases" }] },
  "/api/investigations": { investigations: [{ name: "n-1", at: "2026-12-12T14:30:00Z", symbol: "NVDA", stock: "NVIDIA", facts: 4, found: "It rose." }] },
};

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => (path in answers ? json(answers[path]) : json({ error: "no such route" }, 404))),
  );
}

const requested = () => vi.mocked(fetch).mock.calls.map((c) => c[0]);
const href = (router: ReturnType<typeof makeRouter>) => router.state.location.href;

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent);
const press = (key: string) => fireEvent.keyDown(document.body, { key });

describe("Research's record lists", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Cases reads /v1/cases with the terminal app's columns, newest first", async () => {
    serve();
    renderAt("/research/cases");
    expect(await screen.findByText("case-3")).toBeTruthy();
    expect(requested()).toEqual(["/v1/cases"]);
    expect(headers()).toEqual(["Case", "Started by", "Status", "Matches", "Updated"]);
    const first = within(screen.getAllByRole("row")[1]).getAllByRole("cell");
    expect(first[0].textContent).toBe("case-1");
    expect(first[1].textContent).toBe("social:bluesky:bob");
    expect(screen.getByText("4 rows")).toBeTruthy();
  });

  it("News cases and Questions guess their columns from the first record", async () => {
    serve();
    renderAt("/research/news");
    expect(await screen.findByText("news-3")).toBeTruthy();
    expect(requested()).toEqual(["/v1/news-cases"]);
    expect(headers()[0]).toBe("id");
    cleanup();
    vi.unstubAllGlobals();
    serve();
    renderAt("/research/questions");
    expect(await screen.findByText("q-3")).toBeTruthy();
    expect(requested()).toEqual(["/v1/hypotheses"]);
  });

  it("Methods keep the service's order and read their kind and evidence", async () => {
    serve();
    renderAt("/research/methods");
    expect(await screen.findByText("insider-buy")).toBeTruthy();
    expect(headers()).toEqual(["Method", "Kind", "Evidence"]);
    expect(screen.getAllByRole("row")[1].textContent).toContain("gap-fade");
    expect(screen.getByText("backtest")).toBeTruthy();
  });

  it("Trials list each family from /v1/trading-records and open to its record", async () => {
    serve();
    const router = renderAt("/research/trials");
    expect(await screen.findByText("insider-buy")).toBeTruthy();
    expect(requested()).toEqual(["/v1/trading-records"]);
    expect(headers()).toEqual(["Strategy family", "Trials", "Latest"]);
    fireEvent.click(screen.getByText("insider-buy"));
    await waitFor(() => expect(href(router)).toBe("/research/trials?row=insider-buy"));
    expect(await screen.findByText(/Every trial counts against the family/)).toBeTruthy();
  });

  it("says when a list is empty", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ routing: [] })));
    renderAt("/research/cases");
    expect(await screen.findByText("No research case is open.")).toBeTruthy();
  });
});

describe("the navigation keys", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openPath(typed: string) {
    press("o");
    const box = await screen.findByLabelText("Path");
    fireEvent.change(box, { target: { value: typed } });
    fireEvent.submit(box.closest("form")!);
  }

  it("o on Opened asks for a path and opens it", async () => {
    serve();
    const router = renderAt("/records/list");
    await screen.findByText(/Open a list from/);
    await openPath("/v1/cases");
    await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fcases"));
    expect(await screen.findByText("case-3")).toBeTruthy();
    expect(screen.queryByLabelText("Path")).toBeNull();
  });

  it("o adds the leading slash, as the terminal app does", async () => {
    serve();
    const router = renderAt("/records/list");
    await screen.findByText(/Open a list from/);
    await openPath("v1/cases");
    await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fcases"));
  });

  it.each(["/api/home", "/v1/../api/home", "/v2/cases", "https://example.com/v1/cases", ""])("o refuses %j before any request, and keeps the box open", async (typed) => {
    serve();
    const router = renderAt("/records/lists");
    await screen.findByText("Research cases");
    const before = requested().length;
    await openPath(typed);
    expect((await screen.findByRole("alert")).textContent).toBe("A service path starts with /v1/.");
    expect(requested().length).toBe(before);
    expect(href(router)).toBe("/records/lists");
  });

  it("o works on All records too", async () => {
    serve();
    const router = renderAt("/records/lists");
    await screen.findByText("Research cases");
    await openPath("/v1/library");
    await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Flibrary"));
  });

  it("enter on All records opens the list under the cursor", async () => {
    serve();
    const router = renderAt("/records/lists");
    const row = (await screen.findByText("Research cases")).closest("tr")!;
    row.focus();
    await waitFor(() => expect(row.dataset.cursor).toBeDefined());
    press("Enter"); // the page, not the row: the action runs on the row the page selects
    await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fcases"));
  });

  it("o on Investigations opens the opened note's stock", async () => {
    serve();
    const router = renderAt("/research/notes?row=n-1");
    await screen.findAllByText("It rose."); // the row has been read, so it can be opened
    press("o");
    await waitFor(() => expect(href(router)).toBe("/stocks/NVDA"));
  });

  it("o on Investigations says to open a row first when none is open", async () => {
    serve();
    const router = renderAt("/research/notes");
    await screen.findByText("NVDA");
    press("o");
    expect((await screen.findByRole("status")).textContent).toBe("Open a row first.");
    expect(href(router)).toBe("/research/notes");
  });
});
