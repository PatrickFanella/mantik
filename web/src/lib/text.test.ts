import { describe, expect, it } from "vitest";
import { plain } from "./text";

describe("plain", () => {
  it("does what words.Plain does", () => {
    expect(plain("Collector\ttimer\n  every   weekday​")).toBe("Collector timer every weekday");
    expect(plain("  a‮b\u0007 c� ")).toBe("ab c");
    expect(plain("a b\u0085c")).toBe("a b c");
    expect(plain("")).toBe("");
  });
});
