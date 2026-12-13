import { describe, expect, it } from "vitest";
import { price, until } from "./format";
import { compact, fixed, percent, plainText, plural, signedDollars, trimDecimal, usd } from "./money";

describe("format", () => {
  it("rounds a tie to the even digit, as Go's strconv does", () => {
    expect(fixed(1.125, 2)).toBe("1.12");
    expect(fixed(1.375, 2)).toBe("1.38");
    expect(fixed(1.25, 1)).toBe("1.2");
    expect(fixed(0.5, 0)).toBe("0");
    expect(fixed(1.5, 0)).toBe("2");
    expect(fixed(-1.25, 1)).toBe("-1.2");
    expect(fixed(2.675, 2)).toBe("2.67"); // not a tie: 2.675 is a little under
  });

  it("writes prices, moves and counts as the terminal app does", () => {
    expect(price(1234.5)).toBe("1,234.50");
    expect(price(0.4321)).toBe("0.4321");
    expect(price(-12345.678)).toBe("-12,345.68");
    expect(price(NaN)).toBe("—");
    expect(percent(0.5)).toBe("+0.50%");
    expect(percent(-1.254)).toBe("-1.25%");
    expect(percent(-0.004)).toBe("+0.00%");
    expect(percent(NaN)).toBe("—");
    expect(compact(13250)).toBe("13.2K");
    expect(compact(1250)).toBe("1.2K");
    expect(compact(999)).toBe("999");
    expect(compact(1.25e9)).toBe("1.2B");
    expect(plural(1, "problem")).toBe("1 problem");
    expect(plural(2, "problem")).toBe("2 problems");
  });

  it("writes dollars, rounding half away from zero", () => {
    expect(usd("100412.3456")).toBe("$100,412.35");
    expect(usd("2.005")).toBe("$2.01");
    expect(usd("-2.005")).toBe("-$2.01");
    expect(usd("-0.001")).toBe("-$0.00");
    expect(usd("-0.00")).toBe("$0.00");
    expect(usd("1e3")).toBe("$1,000.00");
    expect(usd("")).toBe("-");
    expect(usd("abc")).toBe("-");
    expect(signedDollars(-12.5)).toBe("-$12.50");
    expect(signedDollars(412.345)).toBe("+$412.35");
  });

  it("trims stored decimals and cleans outside text", () => {
    expect(trimDecimal("1.500000000")).toBe("1.5");
    expect(trimDecimal("2.000000000")).toBe("2");
    expect(trimDecimal("100")).toBe("100");
    expect(plainText("a\tb\n\u001b[31mc‮  d")).toBe("a b [31mc d");
  });

  it("says how far away a time is", () => {
    const min = 60_000;
    expect(until(0)).toBe("now");
    expect(until(10 * min)).toBe("in 11 minutes");
    expect(until(5 * 60 * min)).toBe("in 5 hours");
    expect(until(72 * 60 * min)).toBe("in 3 days");
  });
});
