// The key t on a section whose rows are stocks opens the theories tried on
// the stock in Records › Opened, as the terminal app's openRecords does.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import account from "@/sections/testdata/portfolio-input.json";
import records from "@/sections/testdata/trading-records.json";
import { sectionActions } from "./registry";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const theoryRecords = { records: [] };

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/v1/broker-account") return json(account.account.status);
      if (url === "/v1/trading-records") return json(records);
      if (url.startsWith("/v1/theory-records/stocks/")) return json(theoryRecords);
      return json({ error: "not here" }, 404);
    }),
  );
}

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const href = (router: ReturnType<typeof makeRouter>) => router.state.location.href;

describe("the stock key t", () => {
  beforeEach(() => vi.spyOn(window, "scrollTo").mockImplementation(() => {}));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is the terminal app's key and label on the stock sections the web app has", () => {
    for (const id of ["stocks/stocks", "stocks/scan", "stocks/all", "portfolio/account", "portfolio/orders", "system/data"]) {
      expect(sectionActions[id].map((a) => [a.key, a.label])).toEqual([
        ["i", "investigate"],
        ["w", "watch or unwatch"],
        ["t", "theories tried"],
      ]);
    }
  });

  it("opens the opened holding's theories in Records › Opened, and Back returns", async () => {
    serve();
    const router = renderAt("/portfolio/account?row=SPY");
    await screen.findByRole("region", { name: "SPY" });
    press("t");
    await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Ftheory-records%2Fstocks%2FSPY"));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toContain("/v1/theory-records/stocks/SPY"));
    act(() => router.history.back());
    await waitFor(() => expect(href(router)).toBe("/portfolio/account?row=SPY"));
  });

  it("opens the theories of the Data row under the cursor", async () => {
    serve();
    const router = renderAt("/system/data");
    const row = (await screen.findByRole("link", { name: "BRK.B" })).closest("tr")!;
    act(() => row.focus());
    press("t");
    await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Ftheory-records%2Fstocks%2FBRK.B"));
  });

  it("says a row that is not a stock is not one, and goes nowhere", async () => {
    serve();
    const router = renderAt("/portfolio/account?row=BTC%2FUSD");
    await screen.findByRole("region", { name: "BTC/USD" });
    press("t");
    expect((await screen.findByRole("status")).textContent).toBe("This row is not a stock.");
    expect(href(router)).toBe("/portfolio/account?row=BTC%2FUSD");
  });

  it("asks for a row first when none is open", async () => {
    serve();
    const router = renderAt("/portfolio/account");
    await screen.findByText("SPY");
    press("t");
    expect((await screen.findByRole("status")).textContent).toBe("Open a row first.");
    expect(href(router)).toBe("/portfolio/account");
  });
});
