import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import briefs from "./testdata/briefs.json";
import notes from "./testdata/notes.json";

const nvda = "20261212T154400Z-NVDA.json";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// The server's answers by path; a path it does not know is a 404.
function serve(extra: Record<string, () => Response> = {}) {
  const answers: Record<string, () => Response> = {
    "/api/investigations": () => json({ investigations: notes.list }),
    [`/api/investigations/${nvda}`]: () => json(notes.notes[nvda as keyof typeof notes.notes]),
    "/api/briefs": () => json({ briefs: briefs.list }),
    "/api/briefs/brief-2026-12-12.json": () => json(briefs.briefs["brief-2026-12-12.json" as keyof typeof briefs.briefs]),
    ...extra,
  };
  const fetcher = vi.fn(async (path: string) => answers[path]?.() ?? json({ error: "there is no such file", code: "not_found" }, 404));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const reads = (fetcher: ReturnType<typeof serve>) => fetcher.mock.calls.map((c) => c[0]);

describe("Research", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists the investigations from the local route, not the service", async () => {
    const fetcher = serve();
    renderAt("/research/notes");
    expect(await screen.findByText("A weak week after a strong year.")).toBeTruthy();
    expect(reads(fetcher)).toEqual(["/api/investigations"]);
    expect(screen.getByText("5 rows")).toBeTruthy();
    expect(screen.getByText("No write-up. the writer is not signed in")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /What it found/ })).toBeTruthy();
  });

  it("opens a note, reads it by name and links its stock to the stock page", async () => {
    const fetcher = serve();
    const router = renderAt("/research/notes");
    fireEvent.click(await screen.findByText("A weak week after a strong year."));
    const detail = await screen.findByRole("region", { name: "NVDA NVIDIA Corp" });
    expect(router.state.location.href).toBe(`/research/notes?row=${encodeURIComponent(nvda)}`);
    expect(await within(detail).findByText("WHAT STANDS OUT")).toBeTruthy();
    expect(reads(fetcher)).toContain(`/api/investigations/${nvda}`);
    expect(within(detail).getByText(/research note, not trading advice/)).toBeTruthy();
    expect(within(detail).getByText("PRICES")).toBeTruthy();
    const link = within(detail).getByRole("link", { name: "Open the page for NVDA" });
    expect(link.getAttribute("href")).toBe("/stocks/NVDA");
  });

  it("reads a note only when its row is opened", async () => {
    const fetcher = serve();
    renderAt("/research/notes");
    await screen.findByText("A weak week after a strong year.");
    expect(reads(fetcher).some((p) => p.startsWith("/api/investigations/"))).toBe(false);
  });

  it("says when a note cannot be read, and reads it again", async () => {
    let tries = 0;
    serve({ [`/api/investigations/${nvda}`]: () => (tries++ === 0 ? json({ error: "there is no such file", code: "not_found" }, 404) : json(notes.notes[nvda as keyof typeof notes.notes])) });
    renderAt(`/research/notes?row=${encodeURIComponent(nvda)}`);
    expect(await screen.findByText("The Mantik service said: there is no such file")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("WHAT STANDS OUT")).toBeTruthy();
  });

  it("refreshes the investigations every 10 seconds", async () => {
    const fetcher = serve();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderAt("/research/notes");
      await screen.findByText("A weak week after a strong year.");
      await vi.advanceTimersByTimeAsync(10_500);
      await waitFor(() => expect(reads(fetcher).filter((p) => p === "/api/investigations").length).toBeGreaterThanOrEqual(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists the daily briefs and opens one to its facts and full record", async () => {
    const fetcher = serve();
    renderAt("/research/briefs");
    expect(await screen.findByText("$100,234.57")).toBeTruthy();
    expect(reads(fetcher)).toEqual(["/api/briefs"]);
    expect(screen.getByText("7 rows")).toBeTruthy();
    fireEvent.click(screen.getByText("$100,234.57"));
    const detail = await screen.findByRole("region", { name: "Daily brief, 2026-12-12" });
    expect(await within(detail).findByText("Paper book")).toBeTruthy();
    expect(within(detail).getByText("Strategies")).toBeTruthy();
    expect(within(detail).getByText("Full record")).toBeTruthy();
    expect(reads(fetcher)).toContain("/api/briefs/brief-2026-12-12.json");
  });

  it("says when there is no brief", async () => {
    serve({ "/api/briefs": () => json({ briefs: [] }) });
    renderAt("/research/briefs");
    expect(await screen.findByText("No daily brief is saved yet. Start one in Runs.")).toBeTruthy();
  });
});
