import { describe, expect, it } from "vitest";
import { collectorPane, collectorUnit, collectorWarning, type CollectorAnswer } from "./collector";
import answer from "./testdata/collector.json";
import expected from "./testdata/collector-rows.json";

const all = answer as unknown as CollectorAnswer;

describe("Trading › Collector rows", () => {
  const pane = collectorPane(all, new Date("2026-12-20T12:00:00Z"));

  it("give the terminal app's rows, order and tones", () => {
    // The time is written by the browser in its own zone, so only its sort number is compared.
    const rows = pane.rows.map((r) => ({
      key: r.key,
      cells: r.cells.map((c, i) => ({ text: i === 0 ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })),
    }));
    expect(rows).toEqual(expected.rows);
  });

  it("have the terminal app's columns, with Window the one a phone hides", () => {
    expect(pane.columns.map((c) => ({ title: c.title, width: c.width ?? 0, optional: c.optional ?? false }))).toEqual(expected.columns);
  });

  it("number the runs from the oldest, and list the newest first", () => {
    expect(pane.rows.map((r) => r.key)).toEqual(["5", "4", "3", "2", "1"]);
  });

  it("open to the whole journal entry under the terminal app's title", () => {
    const detail = pane.rows[1].detail!;
    expect(detail.title).toBe("Collector run");
    expect(detail.parts).toEqual([{ value: all.runs[1].record }]);
  });

  it("say the terminal app's words when there are no runs", () => {
    expect(collectorPane({ ...all, runs: [] }, new Date()).empty).toBe(expected.empty);
    expect(collectorPane({ ...all, configured: false, runs: [] }, new Date()).empty).toBe(expected.empty_unconfigured);
  });
});

describe("what a and v run", () => {
  it("name the collector's unit and carry the terminal app's warning", () => {
    expect(collectorUnit).toBe("mantik-qual-collect.service");
    expect(collectorWarning).toBe(
      "The collector reads prices now and hands them to the supervisor, as it does on its schedule. It records a real run in the open trading window, and the supervisor may trade paper money from it.",
    );
  });
});
