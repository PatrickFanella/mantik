import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TableView } from "@/layout/search";
import { ServicesSection } from "./Services";
import units from "./testdata/services.json";

const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

function renderServices(view: TableView = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ServicesSection everySeconds={10} view={view} setView={() => {}} />
    </QueryClientProvider>,
  );
}

describe("System › Services", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("reads /api/services and lists the units", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(units)));
    renderServices();
    expect(await screen.findByText("mantik-supervisor.service")).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/services");
    expect(screen.getByText("13 rows")).toBeTruthy();
  });

  it("opens a unit to its log, read from /api/services/log", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => (path === "/api/services" ? ok(units) : ok({ unit: "mantik-supervisor.service", lines: ["Dec 12 10:01 second", "Dec 12 10:00 first"] }))),
    );
    renderServices({ row: "mantik-supervisor.service" });
    const log = await screen.findByLabelText("Log, newest first");
    expect(log.textContent).toBe("Dec 12 10:01 second\nDec 12 10:00 first");
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toContain("/api/services/log?unit=mantik-supervisor.service");
    const opened = within(screen.getByRole("complementary", { name: "Opened row" }));
    expect(opened.getByText("What it does")).toBeTruthy();
    expect(opened.getByText("Mantik supervisor")).toBeTruthy();
  });

  it("says when a log cannot be read, and reads it again on Reload", async () => {
    let logAnswers = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path === "/api/services") return ok(units);
        logAnswers++;
        return logAnswers === 1 ? new Response(JSON.stringify({ error: "the service's log cannot be read", code: "host_unreadable" }), { status: 502 }) : ok({ unit: "x", lines: ["back"] });
      }),
    );
    renderServices({ row: "mantik-supervisor.service" });
    expect(await screen.findByText("the service's log cannot be read")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.getByLabelText("Log, newest first").textContent).toBe("back"));
  });
});
