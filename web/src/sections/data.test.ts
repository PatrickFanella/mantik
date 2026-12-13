import { describe, expect, it } from "vitest";
import type { storage } from "@/api/types.gen";
import { stockLink } from "@/lib/stock";
import { dataPane } from "./data";
import expected from "./testdata/data.json";
import records from "./testdata/trading-records.json";

const all: storage.TradingRecords = records;
const rows = (r: storage.TradingRecords) => dataPane(r).rows.map((x) => ({ key: x.key, cells: x.cells.map((c) => ({ text: c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })) }));
const head = (r: storage.TradingRecords) => (dataPane(r).headLines ?? []).map((l) => l.map((p) => p.text).join(""));

describe("dataPane", () => {
  it("gives the terminal app's cash rates and rows", () => {
    expect(head(all)).toEqual(expected.rates.headLines);
    expect(rows(all)).toEqual(expected.rates.rows);
  });

  it("draws a cash rate's day count dim, as the terminal app does", () => {
    const line = dataPane(all).headLines?.[1];
    expect(line?.map((p) => p.tone ?? "none")).toEqual(["none", "dim"]);
  });

  it("reads records with no cash rate, and records with nothing", () => {
    const noRates: storage.TradingRecords = { ...all, daily_bars: all.daily_bars?.slice(0, 1) ?? null, cash_rates: null };
    expect(head(noRates)).toEqual(expected["no-rates"].headLines);
    expect(rows(noRates)).toEqual(expected["no-rates"].rows);
    const none: storage.TradingRecords = { ...all, daily_bars: null, cash_rates: null };
    expect(rows(none)).toEqual(expected.none.rows);
    expect(dataPane(none).empty).toBe("No daily price is retained.");
  });

  it("has the terminal app's columns", () => {
    const pane = dataPane(all);
    expect(pane.columns.map((c) => c.title)).toEqual(["Stock", "Days", "From", "To"]);
    expect(pane.columns[1].right).toBe(true);
  });

  it("links every stock row to the stock page and carries its symbol for the stock actions", () => {
    const pane = dataPane(all);
    expect(pane.rows.map((r) => r.link)).toEqual(all.daily_bars?.map((b) => stockLink(b.symbol)));
    expect(pane.rows.map((r) => r.detail?.stock)).toEqual(all.daily_bars?.map((b) => b.symbol));
  });
});
