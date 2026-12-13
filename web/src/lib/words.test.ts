import { describe, expect, it } from "vitest";
import { compareTimes } from "./time";
import { compact, plain, plural, trimDecimal } from "./words";

describe("words", () => {
  it("shortens numbers as Go's Compact does, rounding an exact tie to even", () => {
    expect([0, 7, 999, 1000, 1258, 1250, 1750, 1049, 1051, 2e6, -2500, 3.4e9].map(compact)).toEqual(["0", "7", "999", "1.0K", "1.3K", "1.2K", "1.8K", "1.0K", "1.1K", "2.0M", "-2.5K", "3.4B"]);
    expect(compact(Number.NaN)).toBe("—");
  });

  it("counts things", () => {
    expect(plural(1, "day")).toBe("1 day");
    expect(plural(0, "day")).toBe("0 days");
    expect(plural(1258, "day")).toBe("1.3K days");
  });

  it("drops the zeros a stored decimal ends with", () => {
    expect([ "3.6000", "4", "4.0", "100", "0.50", "0.000"].map(trimDecimal)).toEqual(["3.6", "4", "4", "100", "0.5", "0"]);
  });

  it("makes text plain", () => {
    expect(plain("  a\tb\n c\u0007\u200b ")).toBe("a b c");
  });

  it("compares times to the nanosecond", () => {
    expect(compareTimes("2026-12-12T20:44:00Z", "2026-12-12T20:44:01Z")).toBe(-1);
    expect(compareTimes("2026-12-12T20:44:00.5Z", "2026-12-12T20:44:00.50Z")).toBe(0);
    expect(compareTimes("2026-12-12T20:44:00.123456789Z", "2026-12-12T20:44:00.123456712Z")).toBe(1);
    expect(compareTimes("2026-12-12T20:44:00.1Z", "2026-12-12T20:44:00.123456Z")).toBe(-1);
  });
});
