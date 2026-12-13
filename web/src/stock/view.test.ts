import { describe, expect, it } from "vitest";
import type { service } from "@/api/types.gen";
import { ServiceError } from "@/lib/api";
import facts from "./testdata/facts.json";
import stocks from "./testdata/stocks.json";
import { isSymbol, malformedSymbol, moveTone, stockChart, stockEverySeconds, stockProblem, stockView } from "./view";

const answers = stocks as unknown as Record<string, service.MarketStock>;
const now = new Date("2026-12-12T12:00:00Z");
// Go's Price fact: "126.47 (+0.98% since the last close)".
const [goPrice, goMove] = /^(\S+) \((\S+) since/.exec(facts.full[0][1])!.slice(1);

describe("stockView", () => {
  it("shows every part of a full answer", () => {
    const v = stockView(answers.full, now);
    expect(v.symbol).toBe("NVDA");
    expect(v.name).toBe("NVIDIA Corporation Common Stock");
    expect(v.about).toBe("NASDAQ, tradable");
    expect(v.price).toBe(goPrice);
    expect(v.move).toBe(`${goMove} today`);
    expect(v.moveTone).toBe("good");
    expect(v.delayedNote).toBeUndefined();
    expect(v.chart?.own).toHaveLength(252);
    expect(v.chart?.market).toHaveLength(252);
    expect(v.chart?.caption).toBe("One year of closes; grey is SPY from the same start");
    expect(v.facts[0][0]).toBe("Price");
    expect(v.news).toEqual([
      { when: "11 Dec 17:59", text: "Chipmaker beats estimates (benzinga)" },
      { when: "10 Dec 14:59", text: "Analyst raises target (reuters)" },
    ].map((n, i) => ({ ...n, when: v.news[i].when }))); // times are in the browser's zone
    expect(v.events).toEqual([
      { when: "2026-12-04", text: "cash dividend $0.04 a share" },
      { when: "2026-06-10", text: "forward split" },
    ]);
    expect(v.unavailable).toEqual([]);
  });

  it("says outside regular hours that the price is the last of all exchanges, 15 minutes late", () => {
    const v = stockView(answers.delayed, now);
    expect(v.delayedNote).toMatch(/^Outside regular hours this is the last price of all exchanges, 15 minutes late \(from .+\)\.$/);
  });

  it("names each part the service could not read, in order, and still shows the rest", () => {
    const v = stockView(answers.parts, now);
    expect(v.unavailable).toEqual(["The days could not be read: alpaca timed out", "The news could not be read: the news feed refused the request"]);
    expect(v.chart).toBeUndefined();
    expect(v.news).toEqual([]);
    expect(v.events).toHaveLength(2);
    expect(v.price).toBe(goPrice); // from the quote
  });

  it("copes with null lists", () => {
    const v = stockView({ ...answers.full, days: null, benchmark: null, news: null, events: null, quote: undefined }, now);
    expect(v.price).toBe("—");
    expect(v.news).toEqual([]);
  });

  it("says when a stock is not tradable", () => {
    expect(stockView(answers.untradable, now).about).toBe("OTC, not tradable");
  });

  it("lists at most 12 headlines and 10 changes", () => {
    const many = { ...answers.full, news: Array.from({ length: 20 }, (_, i) => ({ ...answers.full.news![0], id: i })), events: Array.from({ length: 15 }, (_, i) => ({ ...answers.full.events![0], id: String(i) })) };
    const v = stockView(many, now);
    expect(v.news).toHaveLength(12);
    expect(v.events).toHaveLength(10);
  });
});

describe("stockChart", () => {
  it("draws no SPY line for SPY itself", () => {
    const c = stockChart(answers.spy);
    expect(c?.market).toEqual([]);
    expect(c?.caption).toBe("One year of closes");
  });

  it("starts SPY at the stock's first close", () => {
    const c = stockChart(answers.full)!;
    expect(c.market[0].time).toBe(c.own[0].time);
    expect(c.market[0].value).toBeCloseTo(c.own[0].value, 6);
  });

  it("colours the line by the year's move", () => {
    expect(stockChart(answers.full)?.tone).toBe("good");
    const down = { symbol: "X", benchmark: [], days: answers.full.days!.map((d, i) => ({ ...d, close: 200 - i * 0.1 })) };
    expect(stockChart(down)?.tone).toBe("bad");
  });

  it("draws nothing for fewer than 10 days or a flat line", () => {
    expect(stockChart({ symbol: "X", benchmark: [], days: answers.full.days!.slice(0, 9) })).toBeUndefined();
    expect(stockChart({ symbol: "X", benchmark: [], days: answers.full.days!.slice(0, 20).map((d) => ({ ...d, close: 5 })) })).toBeUndefined();
    expect(stockChart({ symbol: "X", benchmark: [], days: null })).toBeUndefined();
  });
});

describe("the page's words", () => {
  it("reads a stock again every minute, as the terminal app does", () => {
    expect(stockEverySeconds).toBe(60);
  });

  it("knows a symbol as the service does", () => {
    for (const ok of ["SPY", "BRK.B", "A", "BF-B", "A1", "ABCDEFGHIJKLMNOPQRST"]) expect(isSymbol(ok)).toBe(true);
    for (const bad of ["", "spy", "1A", "-A", "ABCDEFGHIJKLMNOPQRSTU", "A B", "A/B", "A$"]) expect(isSymbol(bad)).toBe(false);
  });

  it("words each problem", () => {
    expect(stockProblem(new ServiceError("x", 404, "unknown_stock"), "ZZZZ")).toBe("No stock has the symbol ZZZZ.");
    expect(stockProblem(new ServiceError("x", 404, "market_view_not_configured"), "SPY")).toBe(
      "There are no prices: start the service with paper-account-credentials-file and paper-account-id.",
    );
    expect(stockProblem(new ServiceError("x", 422), "a$")).toBe(malformedSymbol("a$"));
    expect(stockProblem(new ServiceError("The Mantik service cannot be reached.", 502, "service_unreachable"), "SPY")).toBe("The Mantik service cannot be reached.");
    expect(stockProblem(new Error("boom"), "SPY")).toBe("boom");
  });

  it("tones moves", () => {
    expect([moveTone(1), moveTone(-1), moveTone(0.004), moveTone(NaN)]).toEqual(["good", "bad", "dim", "dim"]);
  });
});
