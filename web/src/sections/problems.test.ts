import { describe, expect, it } from "vitest";
import type { domain } from "@/api/types.gen";
import { problemsPane, wordTone } from "./problems";
import exceptions from "./testdata/exceptions.json";
import expected from "./testdata/problems.json";

const page: domain.ExceptionPage = exceptions;

// The rows as Go's fixture writes them: the time column is left out, because
// each side writes times in its own zone.
const rows = (p: domain.ExceptionPage) =>
  problemsPane(p, new Date()).rows.map((r) => ({
    key: r.key,
    cells: r.cells.map((c, i) => ({ text: i === 0 ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })),
  }));

describe("problemsPane", () => {
  it("gives the terminal app's rows, order and tones", () => {
    expect(rows(page)).toEqual(expected.some.rows);
    // Open problems first, then newest first, down to the nanosecond.
    expect(rows(page).map((r) => r.key)).toEqual(["exc-open-same-a", "exc-open-same-b", "exc-open-old", "exc-resolved-new", "exc-failed", "exc-degraded", "exc-pending"]);
  });

  it("says nothing was recorded", () => {
    const none: domain.ExceptionPage = { ...page, items: null, has_more: false };
    expect(rows(none)).toEqual(expected.none.rows);
    const pane = problemsPane(none, new Date());
    expect(pane.empty).toBe("No problem has been recorded.");
    expect(pane.headLines).toBeUndefined();
  });

  it("has the terminal app's columns, with Part the one a phone hides", () => {
    const pane = problemsPane(page, new Date());
    expect(pane.columns.map((c) => c.title)).toEqual(["Seen", "State", "Problem", "Part"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["part"]);
  });

  it("says when the list is cut at 100, as the terminal app does", () => {
    const pane = problemsPane(page, new Date());
    expect(pane.headLines?.map((l) => l.map((p) => p.text).join(""))).toEqual(expected.some.headLines);
    expect(pane.headLines?.[0][0].tone).toBe("dim");
  });

  it("opens a row to the whole record under the problem's name", () => {
    const row = problemsPane(page, new Date()).rows.find((r) => r.key === "exc-resolved-new");
    expect(row?.detail?.title).toBe("quote stale");
    expect(row?.detail?.parts).toEqual([{ value: page.items?.find((x) => x.id === "exc-resolved-new") }]);
  });

  it("writes today's times as a clock", () => {
    const now = new Date(page.items![0].at);
    expect(problemsPane(page, now).rows[0].cells[0].text).toMatch(/^\d\d:\d\d:\d\d$/);
  });

  it("does not change the answer it was given", () => {
    const before = JSON.stringify(page);
    problemsPane(page, new Date());
    expect(JSON.stringify(page)).toBe(before);
  });

  it("colours the states the terminal app colours", () => {
    expect(["open", "resolved", "failed", "degraded", "pending", "closed", "OPEN"].map(wordTone)).toEqual(["warn", "good", "bad", "warn", "warn", "none", "warn"]);
  });
});
