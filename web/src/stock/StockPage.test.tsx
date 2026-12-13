import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { service } from "@/api/types.gen";
import { App } from "@/App";
import { makeRouter } from "@/router";
import stocks from "./testdata/stocks.json";

// jsdom has no canvas: the chart is checked in PriceChart.test.tsx.
vi.mock("./PriceChart", () => ({ PriceChart: ({ chart }: { chart: { caption: string } }) => <div data-testid="chart">{chart.caption}</div> }));

const answers = stocks as unknown as Record<string, service.MarketStock>;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const paths = () => vi.mocked(fetch).mock.calls.map((c) => c[0]);

describe("the stock page", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the description, quote and move, chart, numbers, news and changes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, answers.full)));
    renderAt("/stocks/NVDA");
    const page = await screen.findByRole("article", { name: "NVDA" });
    expect(within(page).getByRole("heading", { level: 2 }).textContent).toBe("NVDANVIDIA Corporation Common Stock");
    expect(within(page).getByText("NASDAQ, tradable")).toBeTruthy();
    expect(within(page).getByText(/% today$/).className).toContain("text-tone-good");
    expect((await within(page).findByTestId("chart")).textContent).toBe("One year of closes; grey is SPY from the same start");
    expect(within(page).getByText("Last session").nextElementSibling?.textContent).toMatch(/ on IEX$/);
    expect(within(page).getByText("Chipmaker beats estimates (benzinga)")).toBeTruthy();
    expect(within(page).getByRole("heading", { name: "Splits, dividends and other changes" })).toBeTruthy();
    expect(within(page).getByText("cash dividend $0.04 a share")).toBeTruthy();
    expect(within(page).queryByText(/Outside regular hours/)).toBeNull();
    expect(paths()).toEqual(["/v1/market/stocks/NVDA"]);
    // The Stocks tab's section bar stays, with no section open.
    const bar = screen.getByRole("navigation", { name: "Stocks sections" });
    expect(within(bar).getAllByRole("link").map((a) => a.getAttribute("aria-current"))).toEqual([null, null, null]);
  });

  it("links to the theories tried on the stock, in Records › Opened", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, answers.full)));
    const router = renderAt("/stocks/NVDA");
    const link = await screen.findByRole("link", { name: "Theories tried on NVDA" });
    expect(link.getAttribute("href")).toBe("/records/list?path=%2Fv1%2Ftheory-records%2Fstocks%2FNVDA");
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.href).toBe("/records/list?path=%2Fv1%2Ftheory-records%2Fstocks%2FNVDA"));
  });

  it("says outside regular hours that the price is the last of all exchanges, 15 minutes late", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, answers.delayed)));
    renderAt("/stocks/NVDA");
    expect((await screen.findByText(/^Outside regular hours this is the last price of all exchanges, 15 minutes late/)).textContent).toMatch(/\(from .+\)\.$/);
    expect(screen.getByText("Price from").nextElementSibling?.textContent).toMatch(/, 15 minutes late$/);
  });

  it("names a part the service could not read and shows the rest", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, answers.parts)));
    renderAt("/stocks/NVDA");
    expect((await screen.findByText("The days could not be read: alpaca timed out")).getAttribute("role")).toBe("status");
    expect(screen.getByText("The news could not be read: the news feed refused the request")).toBeTruthy();
    expect(screen.getByText("cash dividend $0.04 a share")).toBeTruthy();
    expect(screen.queryByTestId("chart")).toBeNull();
    expect(screen.queryByRole("heading", { name: "News" })).toBeNull();
  });

  it("says no stock has an unknown symbol, and offers to try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(404, { code: "unknown_stock", error: "unknown stock" })));
    renderAt("/stocks/ZZZZ");
    expect((await screen.findByRole("alert")).textContent).toContain("No stock has the symbol ZZZZ.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it("says why there are no prices when the service has no market view", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(404, { code: "market_view_not_configured", error: "no market view is configured" })));
    renderAt("/stocks/SPY");
    expect((await screen.findByRole("alert")).textContent).toContain("There are no prices: start the service with paper-account-credentials-file and paper-account-id.");
  });

  it("explains a malformed symbol without asking the service", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, {})));
    renderAt("/stocks/1A$");
    expect((await screen.findByRole("alert")).textContent).toContain("“1A$” is not a stock symbol.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("words a service answer of 422 the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(422, { error: "invalid stock symbol" })));
    renderAt("/stocks/SPY");
    expect((await screen.findByRole("alert")).textContent).toContain("is not a stock symbol");
  });

  it("reads again every minute and keeps the last answer when a read fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const read = vi.fn<() => Promise<Response>>(async () => json(200, answers.full));
    vi.stubGlobal("fetch", read);
    renderAt("/stocks/NVDA");
    await screen.findByRole("article", { name: "NVDA" });
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValueOnce(json(502, { error: "cannot reach the Mantik service", code: "service_unreachable" }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect((await screen.findByText(/^Not updated: The Mantik service cannot be reached\./)).getAttribute("data-read")).toBe("failed");
    expect(screen.getByRole("article", { name: "NVDA" })).toBeTruthy();
  });

  it("links back to the Stocks list", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, answers.full)));
    const router = renderAt("/stocks/NVDA");
    fireEvent.click(await screen.findByRole("link", { name: "← Stocks" }));
    await vi.waitFor(() => expect(router.state.location.href).toBe("/stocks/stocks"));
  });
});
