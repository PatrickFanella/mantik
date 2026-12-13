// Stocks › Stocks end to end: the reads, the order, the keys w and g, and the
// stock page's w, with the server's routes stubbed.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { lookUp } from "@/lib/lookups";
import { makeRouter } from "@/router";
import stockAnswer from "@/stock/testdata/stocks.json";
import portfolio from "./testdata/portfolio-input.json";
import input from "./testdata/stocks-input.json";
import records from "./testdata/trading-records.json";
import type { StocksRead } from "./stocks";

vi.mock("@/stock/PriceChart", () => ({ PriceChart: () => null }));

const data = input as StocksRead;
const status = portfolio.account.status;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface Server {
  watched: string[];
  universe: string[];
  account: () => Response;
  quotes: () => Response | undefined;
  calls: string[];
  posts: string[];
}

let server: Server;

function stub() {
  server = {
    watched: [...data.watched],
    universe: data.universe,
    account: () => json({ ...status, positions: data.held }),
    quotes: () => undefined,
    calls: [],
    posts: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      server.calls.push(path);
      const url = new URL(path, "http://web.test");
      const symbols = url.searchParams.get("symbols")?.split(",") ?? [];
      switch (url.pathname) {
        case "/v1/broker-account":
          return server.account();
        case "/api/watchlist":
          if (init?.method === "POST") {
            const { symbol } = JSON.parse(String(init.body)) as { symbol: string };
            server.posts.push(symbol);
            const watched = !server.watched.includes(symbol);
            server.watched = watched ? [...server.watched, symbol].sort() : server.watched.filter((s) => s !== symbol);
            return json({ symbol, watched });
          }
          return json({ symbols: server.watched });
        case "/v1/market/daily-universe":
          return json({ configured: true, symbols: server.universe });
        case "/v1/market/quotes":
          return server.quotes() ?? json({ quotes: data.quotes.filter((q) => symbols.includes(q.symbol)), read_at: "2026-12-12T12:00:00Z" });
        case "/v1/market/history":
          return json({ closes: Object.fromEntries(Object.entries(data.closes).filter(([s]) => symbols.includes(s))), last: {}, read_at: "2026-12-12T12:00:00Z" });
      }
      if (url.pathname === "/v1/trading-records") return json(records);
      if (url.pathname.startsWith("/v1/market/stocks/")) return json(stockAnswer.full);
      return json({ error: "no such route", code: "not_found" }, 404);
    }),
  );
}

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key, ...init });
const keys = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);
const notice = () => screen.getByRole("status").textContent;

describe("Stocks › Stocks", () => {
  const scrollIntoView = Element.prototype.scrollIntoView;
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {};
  });
  afterAll(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  beforeEach(() => {
    sessionStorage.clear();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    stub();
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
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads the account, the watchlist, the universe, then quotes and closes, and lists the terminal app's stocks in its order", async () => {
    lookUp("GME");
    lookUp("MSFT");
    renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "GME" });
    expect(keys()).toEqual(["GME", "MSFT", "AAPL*", "NVDA", "TSLA*", "SPY", "AMZN", "BRK.B", "PENNY", "FLAT", "QQQ"]);
    // The quotes and closes are asked for after the account, the watchlist and the universe.
    const last = (route: string) => server.calls.findLastIndex((c) => c.startsWith(route));
    const firstOf = (route: string) => server.calls.findIndex((c) => c.startsWith(route));
    for (const read of ["/v1/broker-account", "/api/watchlist", "/v1/market/daily-universe"]) expect(last(read)).toBeLessThan(firstOf("/v1/market/quotes"));
    expect(firstOf("/v1/market/quotes")).toBeLessThan(firstOf("/v1/market/history"));
    expect(server.calls.find((c) => c.startsWith("/v1/market/quotes"))).toBe("/v1/market/quotes?symbols=GME,MSFT,AAPL,NVDA,TSLA,SPY,AMZN,BRK.B,PENNY,FLAT,QQQ");
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Stock", "Price", "Move", "3 months", "Held", "1 week", "1 month", "1 year", "RSI", "vs 200d", "Actions"]);
  });

  it("asks for at most 100 stocks in a request", async () => {
    server.universe = Array.from({ length: 230 }, (_, i) => `S${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "SPY" });
    for (const route of ["quotes", "history"]) {
      const sizes = server.calls.filter((c) => c.startsWith(`/v1/market/${route}?`)).map((c) => c.split("symbols=")[1].split(",").length);
      expect(sizes.length).toBe(3);
      expect(sizes.slice(0, -1)).toEqual([100, 100]);
      expect(sizes[2]).toBeGreaterThan(0);
      expect(sizes[2]).toBeLessThanOrEqual(100);
    }
  });

  it("shows the stocks without prices, and why, when the service has no market view", async () => {
    server.quotes = () => json({ error: "no market view is configured", code: "market_view_not_configured" }, 404);
    renderAt("/stocks/stocks");
    expect(await screen.findByText("There are no prices: start the service with paper-account-credentials-file and paper-account-id.")).toBeTruthy();
    expect(keys()).toContain("NVDA");
  });

  it("keeps the section's reads working without a paper account or a universe", async () => {
    server.account = () => json({ error: "", code: "" }, 404);
    server.universe = [];
    renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "TSLA*" });
    expect(keys()).toEqual(["TSLA*", "AAPL*", "SPY", "QQQ"]);
  });

  it("fails the section when the watchlist cannot be read, as the terminal app does", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => (path === "/api/watchlist" ? json({ error: "cannot read the watchlist file", code: "unreadable" }, 500) : real(path, init))));
    renderAt("/stocks/stocks");
    expect(await screen.findByText("The Mantik service said: cannot read the watchlist file")).toBeTruthy();
  });

  it("w on the row under the cursor watches the stock, says so, and reads the list again", async () => {
    lookUp("GME");
    renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "GME" });
    press("j");
    expect(document.activeElement?.getAttribute("data-key")).toBe("GME");
    const before = server.calls.length;
    press("w");
    await waitFor(() => expect(server.posts).toEqual(["GME"]));
    await screen.findByText("GME is on your watchlist.");
    expect(notice()).toBe("GME is on your watchlist.");
    await screen.findByRole("link", { name: "GME*" });
    expect(server.calls.length).toBeGreaterThan(before);
    press("w");
    await screen.findByText("GME is off your watchlist.");
    await screen.findByRole("link", { name: "GME" });
    expect(server.posts).toEqual(["GME", "GME"]);
  });

  it("w shows the server's words when the change fails", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => (init?.method === "POST" ? json({ error: "cannot write the watchlist file", code: "unreadable" }, 500) : real(path, init))));
    renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "SPY" });
    press("j");
    press("w");
    await screen.findByText("cannot write the watchlist file");
  });

  it("w is in the row's menu and the page's menu, with its key", async () => {
    renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "SPY" });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Actions for SPY" }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole("menuitem", { name: /Watch or unwatch/ })).toBeTruthy();
  });

  it("g asks for a symbol, adds the stock to the looked-up stocks and opens its page; it is listed first afterwards", async () => {
    const router = renderAt("/stocks/stocks");
    await screen.findByRole("link", { name: "SPY" });
    press("g");
    const box = await screen.findByRole("dialog", { name: "Go to a stock" });
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: "$tsla2" } });
    fireEvent.submit(within(box).getByRole("textbox"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/TSLA2"));
    await screen.findByRole("article", { name: "NVDA" }); // the stub answers every symbol alike
    expect(JSON.parse(sessionStorage.getItem("mantik.lookups")!)).toEqual(["TSLA2"]);
    fireEvent.click(screen.getByRole("link", { name: "← Stocks" }));
    await screen.findByRole("link", { name: "SPY" });
    await waitFor(() => expect(keys()[0]).toBe("TSLA2"));
    expect(server.calls.find((c) => c.startsWith("/v1/market/quotes?"))).toBeTruthy();
    expect(server.calls.filter((c) => c.startsWith("/v1/market/quotes?")).at(-1)).toMatch(/symbols=TSLA2,/);
  });

  it("g works from any page and refuses what is not one symbol", async () => {
    renderAt("/portfolio/account");
    await screen.findByRole("columnheader", { name: "Gain or loss" });
    press("g");
    const box = await screen.findByRole("dialog", { name: "Go to a stock" });
    const field = within(box).getByRole("textbox");
    fireEvent.change(field, { target: { value: "AAPL MSFT" } });
    fireEvent.submit(field);
    expect((await within(box).findByRole("alert")).textContent).toBe("Type one stock symbol, for example AAPL.");
    expect(sessionStorage.getItem("mantik.lookups")).toBeNull();
  });

  it("the palette has Go to a stock, which asks as g does", async () => {
    renderAt("/portfolio/account");
    await screen.findByRole("columnheader", { name: "Gain or loss" });
    press(":");
    const palette = await screen.findByRole("dialog", { name: "What do you want to do?" });
    fireEvent.change(within(palette).getByRole("combobox"), { target: { value: "go to a stock" } });
    fireEvent.click(await within(palette).findByRole("option", { name: /Go to a stock/ }));
    expect(await screen.findByRole("dialog", { name: "Go to a stock" })).toBeTruthy();
  });

  it("w works on a stock's page, and its menu and the palette offer it", async () => {
    renderAt("/stocks/NVDA");
    await screen.findByRole("article", { name: "NVDA" });
    expect(sessionStorage.getItem("mantik.lookups")).toBe('["NVDA"]');
    fireEvent.pointerDown(screen.getByRole("button", { name: "Actions for NVDA" }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole("menuitem", { name: /Watch or unwatch/ })).toBeTruthy();
    press("Escape");
    press("w");
    await waitFor(() => expect(server.posts).toEqual(["NVDA"]));
    await screen.findByText("NVDA is on your watchlist.");
    press(":");
    const palette = await screen.findByRole("dialog", { name: "What do you want to do?" });
    // The terminal app's order on a stock: investigate, watch or unwatch, theories tried.
    expect(within(palette).getAllByRole("option")[1].textContent).toContain("Watch or unwatch");
    expect(within(palette).getAllByRole("option")[1].textContent).toContain("this page");
  });

  it("w works in Holdings, Orders and System › Data, on the row under the cursor", async () => {
    server.account = () => json(status); // the fixture's own positions and orders
    const cases = [
      ["/portfolio/account", status.positions[0].symbol],
      ["/portfolio/orders", status.orders[0].symbol],
      ["/system/data", records.daily_bars[0].symbol],
    ] as const;
    for (const [url, symbol] of cases) {
      cleanup();
      server.posts.length = 0;
      renderAt(url);
      await screen.findAllByRole("row");
      await screen.findByRole("link", { name: symbol }).catch(() => screen.findByText(symbol));
      press("j");
      press("w");
      await waitFor(() => expect({ url, posts: server.posts }).toEqual({ url, posts: [symbol] }));
    }
  });
});
