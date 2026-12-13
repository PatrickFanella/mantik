import { describe, expect, it } from "vitest";
import type { service } from "@/api/types.gen";
import { compact, fixed, measureStock, percent, plainText, price, stockFacts } from "./measures";
import expected from "./testdata/facts.json";
import stocks from "./testdata/stocks.json";

const answers = stocks as unknown as Record<string, service.MarketStock>;

// Go writes the "Price from" line without its time, which each side writes in
// its own zone.
const withoutTime = (facts: [string, string][]) => facts.map(([l, v]) => (l === "Price from" ? [l, v.replace(/^.*?(, 15 minutes late)$/, "$1")] : [l, v]));

describe("stockFacts", () => {
  it.each(Object.keys(expected))("gives the terminal app's numbers for %s", (name) => {
    const stock = answers[name];
    const facts = stockFacts(measureStock(stock), stock.quote);
    expect(withoutTime(facts)).toEqual(expected[name as keyof typeof expected]);
  });

  it("says the price is late and leaves out IEX when the quote is delayed", () => {
    const facts = Object.fromEntries(stockFacts(measureStock(answers.delayed), answers.delayed.quote));
    expect(facts["Price from"]).toMatch(/, 15 minutes late$/);
    expect(facts["Last session"]).toBeUndefined(); // the late quote has no session range
    expect(Object.fromEntries(stockFacts(measureStock(answers.full), answers.full.quote))["Last session"]).toMatch(/ on IEX$/);
  });

  it("leaves out what too few days cannot give", () => {
    const labels = stockFacts(measureStock(answers.short), answers.short.quote).map(([l]) => l);
    expect(labels).not.toContain("RSI (14 days)");
    expect(labels).not.toContain("200-day average");
    expect(labels).toContain("1 week");
  });
});

describe("number words", () => {
  it("writes prices as Go does", () => {
    expect(price(1234567.891)).toBe("1,234,567.89");
    expect(price(0.5)).toBe("0.5000");
    expect(price(-1234.5)).toBe("-1,234.50");
    expect(price(NaN)).toBe("—");
  });

  it("writes percents with a sign and no negative zero", () => {
    expect(percent(1.234)).toBe("+1.23%");
    expect(percent(-0.004)).toBe("+0.00%");
    expect(percent(-12.5)).toBe("-12.50%");
    expect(percent(NaN)).toBe("—");
  });

  it("rounds a tie to even like Go's %.f, and anything else to the nearest", () => {
    expect(fixed(0.5, 0)).toBe("0");
    expect(fixed(1.5, 0)).toBe("2");
    expect(fixed(2.5, 0)).toBe("2");
    expect(fixed(-2.5, 0)).toBe("-2");
    expect(fixed(0.125, 2)).toBe("0.12");
    expect(fixed(0.375, 2)).toBe("0.38");
    expect(fixed(1.005, 2)).toBe("1.00"); // 1.005 is a little under
    expect(fixed(54.7, 0)).toBe("55");
  });

  it("shortens large numbers", () => {
    expect(compact(182_200_000)).toBe("182.2M");
    expect(compact(999)).toBe("999");
    expect(compact(2.5e12)).toBe("2.5T");
  });

  it("makes outside text plain", () => {
    expect(plainText("a\n  b\t‮c\u0007d")).toBe("a b cd");
  });
});
