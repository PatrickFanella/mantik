import { describe, expect, it } from "vitest";
import { briefParts, briefsPane, decimal, percent, usd, type BriefAnswer, type BriefsAnswer } from "./briefs";
import briefsFile from "./testdata/briefs.json";
import expected from "./testdata/research.json";

const list = briefsFile.list as BriefsAnswer["briefs"];
const briefs = briefsFile.briefs as unknown as Record<string, BriefAnswer>;

describe("Research › Daily briefs rows", () => {
  const pane = briefsPane({ briefs: list });

  it("have the terminal app's columns", () => {
    expect(pane.columns.map((c) => c.title)).toEqual(["Day", "Equity", "Return", "Paper book"]);
    expect(pane.columns.filter((c) => c.right).map((c) => c.title)).toEqual(["Equity", "Return"]);
    expect(pane.empty).toBe("No daily brief is saved yet. Start one in Runs.");
  });

  it("give the terminal app's cells, in the order the server lists them", () => {
    const cells = pane.rows.map((r) => r.cells.map((c) => ({ text: c.text, tone: c.tone ?? "none" })));
    expect(cells).toEqual(expected.briefs.cells);
  });

  it("open to a brief read by file name, with the day as the title", () => {
    expect(pane.rows[0].key).toBe("brief-2026-12-12.json");
    expect(pane.rows[0].detail?.title).toBe("Daily brief, 2026-12-12");
    expect(pane.rows[0].detail?.read?.path).toBe("/api/briefs/brief-2026-12-12.json");
  });
});

describe("a brief's parts", () => {
  it("start with the terminal app's facts, then the whole record", () => {
    for (const name of Object.keys(briefs)) {
      const [facts, full] = briefParts(briefs[name]);
      // Written is a time in the browser's zone.
      const got = "facts" in facts ? facts.facts.map(([label, text]) => [label, label === "Written" ? "" : text]) : [];
      expect({ name, got }).toEqual({ name, got: expected.briefs.facts[name as keyof typeof expected.briefs.facts] });
      expect(full).toEqual({ heading: "Full record", value: briefs[name].brief });
    }
  });
});

describe("numbers", () => {
  it("usd rounds half away from zero, adds commas and keeps a negative sign", () => {
    expect(usd("100234.567")).toBe("$100,234.57");
    expect(usd("999999.995")).toBe("$1,000,000.00");
    expect(usd("0.005")).toBe("$0.01");
    expect(usd("-0.005")).toBe("-$0.01");
    expect(usd("-0.001")).toBe("-$0.00");
    expect(usd("-0")).toBe("$0.00");
    expect(usd("12")).toBe("$12.00");
    expect(usd("0.5")).toBe("$0.50");
    expect(usd("")).toBe("-");
    expect(usd("n/a")).toBe("-");
  });

  it("percent keeps a sign, shows a small move as zero and rounds a tie to even like Go", () => {
    expect(percent(1.23456)).toBe("+1.23%");
    expect(percent(-0.0051)).toBe("-0.01%");
    expect(percent(-0.004)).toBe("+0.00%");
    expect(percent(0.125)).toBe("+0.12%");
    expect(percent(0.375)).toBe("+0.38%");
    expect(percent(NaN)).toBe("—");
  });

  it("decimal is NaN for anything but a number", () => {
    expect(decimal("0.0123")).toBeCloseTo(0.0123);
    expect(decimal("")).toBeNaN();
    expect(decimal("abc")).toBeNaN();
  });
});
