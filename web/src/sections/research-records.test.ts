import { describe, expect, it } from "vitest";
import type { storage } from "@/api/types.gen";
import type { Cell, Pane } from "@/table/pane";
import type { RecordColumn } from "./records";
import { recordListPane, researchCases, researchMethods, researchNewsCases, researchQuestions, type RecordListSpec } from "./research-records";
import input from "./testdata/research-records-input.json";
import want from "./testdata/research-records.json";
import { trialsPane } from "./trials";

const now = new Date("2026-12-12T21:00:00Z");
const specs: Record<string, RecordListSpec> = { cases: researchCases, "news cases": researchNewsCases, questions: researchQuestions, methods: researchMethods };

// The rows as Go's fixture writes them: a time's text is left out, because
// each side writes times in its own zone.
function rows(pane: Pane) {
  const cell = (c: Cell) => ({ text: c.tone === "dim" && c.num !== undefined ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) });
  return pane.rows.map((r) => ({ key: r.key, cells: r.cells.map(cell) }));
}
const shape = (c: { title: string; width?: number; right?: boolean; optional?: boolean }) => ({
  title: c.title,
  ...(c.width ? { width: c.width } : {}),
  ...(c.right ? { right: true } : {}),
  ...(c.optional ? { optional: true } : {}),
});
const spec = (c: RecordColumn) => ({ ...shape(c), path: c.path });

describe("Research's record lists, copied from the terminal app", () => {
  for (const c of input.lists) {
    const key = c.name.split(",")[0];
    const s = specs[key];
    it(`gives Go's path, field, order, words, columns and rows: ${c.name}`, () => {
      expect(s).toBeDefined();
      expect(s.path).toBe(c.path);
      expect(s.list).toBe(c.list);
      expect(s.newestFirst).toBe(c.newest_first ?? false);
      expect(s.empty).toBe(c.empty);
      expect((s.columns ?? []).map(spec)).toEqual(c.columns ?? []);
      const pane = recordListPane(s, c.answer, now);
      const w = (want.lists as Record<string, { columns: unknown[]; rows: unknown[] }>)[c.name];
      expect(pane.columns.map(shape)).toEqual(w.columns.map((x) => shape(x as RecordColumn)));
      expect(rows(pane)).toEqual(w.rows);
      expect(pane.empty).toBe(c.empty);
    });
  }

  it("covers every list", () => {
    const covered = new Set(input.lists.map((c) => c.name.split(",")[0]));
    expect([...covered].sort()).toEqual(Object.keys(specs).sort());
  });

  it("guesses columns for News cases and Questions, as the terminal app does, and shows the newest first", () => {
    const pane = recordListPane(researchQuestions, { questions: [{ id: "q-1", status: "open" }, { id: "q-2", status: "answered" }] }, now);
    expect(pane.columns.map((c) => c.title)).toEqual(["id", "status"]);
    expect(pane.rows.map((r) => r.key)).toEqual(["q-2", "q-1"]);
  });

  it("says the list is empty when the field is missing or not a list", () => {
    for (const answer of [{}, { routing: null }, { routing: "x" }, null]) {
      const pane = recordListPane(researchCases, answer, now);
      expect(pane.rows).toEqual([]);
      expect(pane.empty).toBe("No research case is open.");
    }
  });

  it("opens a row to its whole record", () => {
    const pane = recordListPane(researchMethods, { methods: [{ id: "gap-fade", definition: { entry: { kind: "signal" } } }] }, now);
    expect(pane.rows[0].detail).toEqual({ title: "gap-fade", parts: [{ value: { id: "gap-fade", definition: { entry: { kind: "signal" } } } }] });
  });
});

describe("Research › Trials, copied from trialsPane", () => {
  const records = (trials: storage.TrialListing[] | null) => ({ trials }) as storage.TradingRecords;
  const w = want.trials;

  it("gives Go's columns, keys, cells and order", () => {
    const pane = trialsPane(records(input.trials), now);
    expect(pane.columns.map(shape)).toEqual(w.columns);
    expect(rows(pane)).toEqual(w.rows);
    expect(pane.empty).toBe(w.empty);
  });

  it("says no trial is registered when the service lists none", () => {
    for (const trials of [null, []]) {
      const pane = trialsPane(records(trials), now);
      expect(pane.rows).toEqual([]);
      expect(pane.empty).toBe(want.trials_empty);
    }
  });

  it("opens a family to its record and says every trial counts", () => {
    const pane = trialsPane(records(input.trials), now);
    expect(pane.rows[0].detail).toEqual({
      title: "gap-fade",
      parts: [{ value: input.trials[0] }, { lines: [{ kind: "meta", text: "Every trial counts against the family: more tries need stronger evidence to pass." }] }],
    });
  });
});
