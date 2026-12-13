import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import { collectorWarning } from "./collector";
import answer from "./testdata/collector.json";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const started = { id: 7, title: "Start mantik-qual-collect.service", command: "systemctl --user start mantik-qual-collect.service", state: "running", started: "2026-12-13T10:00:00Z" };

function renderCollector() {
  const router = makeRouter(createMemoryHistory({ initialEntries: ["/trading/collector"] }));
  render(<App router={router} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })} />);
  return router;
}

const press = (key: string) => fireEvent.keyDown(document.body, { key });
const posts = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST").map(([path, init]) => [path, JSON.parse(String(init?.body))]);

describe("Trading › Collector", () => {
  let jobAnswer: () => Response;
  beforeEach(() => {
    jobAnswer = () => json(started, 201);
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/collector") return json(answer);
        if (path === "/api/jobs" && init?.method === "POST") return jobAnswer();
        if (path === "/api/jobs/7") return json({ ...started, state: "done", ended: "2026-12-13T10:00:01Z", lines: [] });
        return json({});
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists the runs from /api/collector and opens one to its record", async () => {
    renderCollector();
    expect(await screen.findByText("cycle-9")).toBeTruthy();
    expect(screen.getByText("5 rows")).toBeTruthy();
    expect(screen.getByText("too early")).toBeTruthy();
    fireEvent.click(screen.getByText("the quote feed is down"));
    const opened = await screen.findByRole("complementary", { name: "Opened row" });
    expect(within(opened).getByText("Collector run")).toBeTruthy();
  });

  it("asks with the terminal app's warning before key a starts the unit as a run, then reads the list again", async () => {
    renderCollector();
    await screen.findByText("cycle-9");
    const reads = () => vi.mocked(fetch).mock.calls.filter(([path]) => path === "/api/collector").length;
    const before = reads();
    press("a");
    const box = await screen.findByRole("alertdialog");
    expect(within(box).getByText("Start mantik-qual-collect.service?")).toBeTruthy();
    expect(within(box).getByText(collectorWarning)).toBeTruthy();
    expect(posts()).toEqual([]);
    fireEvent.click(within(box).getByRole("button", { name: /yes/i }));
    await waitFor(() => expect(posts()).toEqual([["/api/jobs", { kind: "systemctl", verb: "start", unit: "mantik-qual-collect.service", title: "Start mantik-qual-collect.service" }]]));
    expect(await screen.findByText("Start mantik-qual-collect.service is done.")).toBeTruthy();
    // After the run ends the section is read again.
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it("starts nothing when the owner says no", async () => {
    renderCollector();
    await screen.findByText("cycle-9");
    press("a");
    const box = await screen.findByRole("alertdialog");
    fireEvent.click(within(box).getByRole("button", { name: /no|cancel/i }));
    expect(posts()).toEqual([]);
  });

  it("shows the collector's log as a run called Collector log, with no question", async () => {
    renderCollector();
    await screen.findByText("cycle-9");
    press("v");
    await waitFor(() => expect(posts()).toEqual([["/api/jobs", { kind: "journalctl", unit: "mantik-qual-collect.service", title: "Collector log" }]]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("says the server's reason when the collector unit is not installed", async () => {
    jobAnswer = () => json({ error: "that is not one of Mantik's services", code: "not_allowed" }, 403);
    renderCollector();
    await screen.findByText("cycle-9");
    press("v");
    expect(await screen.findByText("that is not one of Mantik's services")).toBeTruthy();
    press("a");
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /yes/i }));
    await waitFor(() => expect(screen.getAllByText("that is not one of Mantik's services").length).toBeGreaterThan(0));
  });
});
