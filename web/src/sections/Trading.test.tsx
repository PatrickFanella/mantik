import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DecisionsSection, IdeasSection, WindowsSection } from "./Trading";
import input from "./testdata/trading-input.json";

const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const status = (code: number, body: unknown = {}) => new Response(JSON.stringify(body), { status: code });

function renderSection(Section: typeof DecisionsSection) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Section everySeconds={60} view={{}} setView={() => {}} />
    </QueryClientProvider>,
  );
}

describe("Trading sections", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("Windows reads /v1/trading-records and lists each window", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(input.records)));
    renderSection(WindowsSection);
    expect(await screen.findByText("rehearsal-window-3")).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/v1/trading-records");
    expect(screen.getByText("6 rows")).toBeTruthy();
    expect(screen.getByText("closing its holdings")).toBeTruthy();
  });

  it("Ideas reads mantik web's /api/ideas", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(input.ideas)));
    renderSection(IdeasSection);
    expect(await screen.findByText("not-yet")).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/ideas");
  });

  it("Decisions joins the three lists and skips one the service does not offer", async () => {
    const answers = input.decisions.all;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path === "/v1/paper-outcomes") return status(404);
        return ok(path === "/v1/paper-decisions" ? answers[0] : answers[2]);
      }),
    );
    renderSection(DecisionsSection);
    expect(await screen.findByText("dec-1")).toBeTruthy();
    expect(screen.getByText("attr-1")).toBeTruthy();
    expect(screen.queryByText("out-1")).toBeNull();
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0]).sort()).toEqual(["/v1/paper-attribution", "/v1/paper-decisions", "/v1/paper-outcomes"]);
  });

  it("Decisions shows a failed list as an error, not as a shorter table", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => (path === "/v1/paper-outcomes" ? status(502, { error: "cannot reach the Mantik service", code: "service_unreachable" }) : ok({}))));
    renderSection(DecisionsSection);
    expect(await screen.findByText("The Mantik service cannot be reached.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy());
  });
});
