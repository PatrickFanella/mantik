import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { stockLink } from "@/lib/stock";
import { makeRouter } from "@/router";
import answer from "./testdata/stocks.json";

vi.mock("./PriceChart", () => ({ PriceChart: () => null }));

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

describe("/stocks/<SYMBOL> and the Stocks tab's sections", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(answer.full), { headers: { "Content-Type": "application/json" } })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([["stocks", "Stocks › Stocks"]])("keeps /stocks/%s a section", async (id, title) => {
    const router = renderAt(`/stocks/${id}`);
    expect(await screen.findByText(`${title} is not in the web app yet.`)).toBeTruthy();
    expect(router.state.location.href).toBe(`/stocks/${id}`);
    expect(fetch).not.toHaveBeenCalled();
    const bar = screen.getByRole("navigation", { name: "Stocks sections" });
    expect(within(bar).getByRole("link", { name: title.split(" › ")[1] }).getAttribute("aria-current")).toBe("page");
  });

  it.each([
    ["scan", "Market scan", "/v1/market/scan"],
    ["all", "All stocks", "/v1/market/closes"],
  ])("keeps /stocks/%s a section that reads its own route", async (id, title, path) => {
    const router = renderAt(`/stocks/${id}`);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(path);
    expect(router.state.location.href).toBe(`/stocks/${id}`);
    expect(screen.queryByRole("article")).toBeNull();
    const bar = screen.getByRole("navigation", { name: "Stocks sections" });
    expect(within(bar).getByRole("link", { name: title }).getAttribute("aria-current")).toBe("page");
  });

  it("opens a symbol as a stock page", async () => {
    const router = renderAt("/stocks/NVDA");
    expect(await screen.findByRole("article", { name: "NVDA" })).toBeTruthy();
    expect(router.state.location.href).toBe("/stocks/NVDA");
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/v1/market/stocks/NVDA");
  });

  it("opens a symbol with a dot or hyphen", async () => {
    renderAt("/stocks/BRK.B");
    await screen.findByRole("article", { name: "NVDA" }); // the stub answers every symbol alike
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/v1/market/stocks/BRK.B");
  });

  it("writes a lower-case symbol in capitals, which no section id is", async () => {
    const router = renderAt("/stocks/nvda");
    expect(await screen.findByRole("article", { name: "NVDA" })).toBeTruthy();
    expect(router.state.location.href).toBe("/stocks/NVDA");
  });

  it("keeps refusing an unknown section in any other tab", async () => {
    renderAt("/system/nvda");
    expect(await screen.findByText("The web app has no such page.")).toBeTruthy();
  });

  it("is what stockLink opens", async () => {
    // Start on a section that reads nothing, so the stub answers only the stock.
    const router = makeRouter(createMemoryHistory({ initialEntries: ["/stocks/stocks"] }));
    render(<App router={router} queryClient={new QueryClient()} />);
    await screen.findByText("Stocks › Stocks is not in the web app yet.");
    await router.navigate(stockLink("nvda"));
    expect(await screen.findByRole("article", { name: "NVDA" })).toBeTruthy();
    expect(router.state.location.href).toBe("/stocks/NVDA");
  });
});

describe("stockLink", () => {
  it("builds the page's address with the symbol in capitals", () => {
    expect(stockLink("spy")).toEqual({ to: "/$tab/$section", params: { tab: "stocks", section: "SPY" } });
  });
});
