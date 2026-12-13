import { describe, expect, it } from "vitest";
import type { alpaca } from "@/api/types.gen";
import { ServiceError } from "@/lib/api";
import expected from "./testdata/stocks-rows.json";
import input from "./testdata/stocks-input.json";
import { marketProblem, sparkline, stockOrder, stocksPane, type StocksRead } from "./stocks";

const read: StocksRead = input as StocksRead;
const cells = (r: StocksRead) => stocksPane(r).rows.map((x) => ({ key: x.key, cells: x.cells.map((c) => ({ text: c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })) }));

describe("stockOrder", () => {
  it("lists the stocks in the terminal app's order", () => {
    expect(stockOrder(read.held, read.watched, read.universe, read.lookups)).toEqual(expected.symbols);
  });

  it("puts looked-up stocks first, then held by symbol, watched, the universe, SPY and QQQ, each once", () => {
    const held = [{ symbol: "NVDA" }, { symbol: "AAPL" }] as alpaca.PaperHolding[];
    expect(stockOrder(held, ["TSLA", "AAPL"], ["MSFT", "SPY"], ["GME", "NVDA"])).toEqual(["GME", "NVDA", "AAPL", "TSLA", "MSFT", "SPY", "QQQ"]);
    expect(stockOrder([], [], [], [])).toEqual(["SPY", "QQQ"]);
  });

  it("leaves out what is not a stock symbol", () => {
    expect(stockOrder([], ["tsla", "A B", "$X", "OK"], ["", "TOOLONGSYMBOLXXXXX"], [])).toEqual(["OK", "SPY", "QQQ"]);
  });
});

describe("stocksPane", () => {
  it("gives the terminal app's rows, cells and tones", () => {
    expect(cells(read)).toEqual(expected.rows);
  });

  it("has the terminal app's columns, with the detail columns the ones a phone hides", () => {
    const pane = stocksPane(read);
    expect(pane.columns.map((c) => c.title)).toEqual(expected.columns);
    expect(pane.columns.filter((c) => !c.optional).map((c) => c.id)).toEqual(["stock", "price", "move"]);
    expect(pane.empty).toBe(expected.empty);
  });

  it("marks a watched stock with a star and links every row to its page", () => {
    const rows = stocksPane(read).rows;
    expect(rows.find((r) => r.key === "TSLA")?.cells[0].text).toBe("TSLA*");
    expect(rows.find((r) => r.key === "NVDA")?.cells[0].text).toBe("NVDA");
    for (const r of rows) {
      expect(r.link).toEqual({ to: "/$tab/$section", params: { tab: "stocks", section: r.key } });
      expect(r.detail?.stock).toBe(r.key);
    }
  });

  it("shows why prices are missing above the table", () => {
    expect(stocksPane(read).headLines).toBeUndefined();
    expect(stocksPane({ ...read, problem: "Prices are missing. x" }).headLines).toEqual([[{ text: "Prices are missing. x", tone: "warn" }]]);
  });

  it("lists SPY and QQQ for a reader with nothing else", () => {
    const pane = stocksPane({ held: [], watched: [], universe: [], lookups: [], quotes: [], closes: {} });
    expect(pane.rows.map((r) => r.key)).toEqual(["SPY", "QQQ"]);
    expect(pane.rows[0].cells.map((c) => c.text)).toEqual(["SPY", "—", "—", "", "", "—", "—", "—", "—", "—"]);
  });
});

describe("marketProblem", () => {
  it("says what to start when the service has no market view", () => {
    const err = new ServiceError("The Mantik service said: no market view is configured", 404, "market_view_not_configured", "no market view is configured");
    expect(marketProblem(err)).toBe(expected.problems.not_configured);
  });

  it("otherwise says that prices are missing, and why", () => {
    expect(marketProblem(new ServiceError("The Mantik service cannot be reached.", 502, "service_unreachable"))).toBe(expected.problems.other);
    expect(marketProblem(new Error("a\nb​"))).toBe("Prices are missing. a b");
  });
});

describe("sparkline", () => {
  it("draws nothing for fewer than two values", () => {
    expect(sparkline([], 14)).toBe("");
    expect(sparkline([3], 14)).toBe("");
  });

  it("draws the lowest value low and the highest high, and a flat line in the middle", () => {
    expect(sparkline([1, 2, 3, 4, 5, 6, 7, 8], 8)).toBe("▁▂▃▄▅▆▇█");
    expect(sparkline([5, 5, 5], 14)).toBe("▄▄▄");
  });

  it("draws at most the given width, sampled across the values", () => {
    expect(sparkline(Array.from({ length: 63 }, (_, i) => i), 14)).toHaveLength(14);
  });
});
