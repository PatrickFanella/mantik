import { describe, expect, it } from "vitest";
import type { Cell, Pane } from "@/table/pane";
import { guessColumns, jsonPath, largestList, openedPane, recordPane, servicePath, wordTone, type RecordColumn } from "./records";
import cases from "./testdata/records-input.json";
import wants from "./testdata/records.json";

interface Case {
  name: string;
  path: string;
  answer: unknown;
  columns?: RecordColumn[];
  newest_first?: boolean;
  list?: string;
}

interface Want {
  kind: "table" | "page";
  list?: string;
  guessed?: RecordColumn[];
  columns?: RecordColumn[];
  rows?: { key: string; cells: { text: string; tone: string; num?: number }[] }[];
}

const inputs = cases as Case[];
const expected = wants as Record<string, Want>;
const now = new Date("2026-12-12T21:00:00Z");

// The rows as Go's fixture writes them: a time's text is left out, because
// each side writes times in its own zone.
function rows(pane: Pane) {
  const cell = (c: Cell) => ({ text: c.tone === "dim" && c.num !== undefined ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) });
  return pane.rows.map((r) => ({ key: r.key, cells: r.cells.map(cell) }));
}

const columnsOf = (pane: Pane) => pane.columns.map((c) => ({ title: c.title, ...(c.width ? { width: c.width } : {}), ...(c.optional ? { optional: true } : {}) }));
const shape = (cols: { title: string; width?: number; optional?: boolean }[]) => cols.map((c) => ({ title: c.title, ...(c.width ? { width: c.width } : {}), ...(c.optional ? { optional: true } : {}) }));
const specOf = (cols: RecordColumn[]) => cols.map((c) => ({ title: c.title, ...(c.width ? { width: c.width } : {}), ...(c.optional ? { optional: true } : {}), path: c.path }));

describe("the terminal app's record tables, copied", () => {
  it("has a case for every answer Go wrote", () => {
    expect(inputs.map((c) => c.name).sort()).toEqual(Object.keys(expected).sort());
    expect(inputs.length).toBeGreaterThan(10);
  });

  for (const c of inputs) {
    it(`gives Go's columns, keys, cells, tones and order: ${c.name}`, () => {
      const want = expected[c.name];
      if (c.list) {
        const items = (c.answer as Record<string, unknown[]>)[c.list];
        const pane = recordPane(items, c.columns, c.newest_first ?? false, "nothing", now);
        expect(columnsOf(pane)).toEqual(shape(want.columns ?? []));
        expect(rows(pane)).toEqual(want.rows);
        return;
      }
      const pane = openedPane(c.answer, now);
      if (want.kind === "page") {
        expect(pane).toBeUndefined();
        return;
      }
      expect(pane).toBeDefined();
      const list = largestList(c.answer);
      expect(list?.name).toBe(want.list);
      expect(specOf(guessColumns(list?.items ?? []))).toEqual(want.guessed ?? []);
      expect(columnsOf(pane as Pane)).toEqual(shape(want.guessed?.length ? want.guessed : [{ title: "Record" }]));
      expect(rows(pane as Pane)).toEqual(want.rows);
    });
  }

  it("gives each column an id of its own, for the URL", () => {
    const pane = recordPane([{ a: { name: "x" }, b: { name: "y" } }], [{ title: "Name", path: "a.name" }, { title: "Name", path: "b.name" }], false, "", now);
    expect(pane.columns.map((c) => c.id)).toEqual(["name", "name-1"]);
    expect(recordPane([{ id: "a" }], undefined, false, "", now).columns.map((c) => c.id)).toEqual(["id"]);
  });

  it("opens a row to its whole record, and the rest of the answer to what is left", () => {
    const pane = openedPane({ total: 3, records: [{ id: "a", n: 1 }, { id: "b", n: 2 }] }, now) as Pane;
    expect(pane.rows[0].detail).toEqual({ title: "a", parts: [{ value: { id: "a", n: 1 } }] });
    expect(pane.rows[2].detail).toEqual({ title: "Everything else in this answer", parts: [{ value: { total: 3 } }] });
  });

  it("says what a chosen-columns table says when it has no rows", () => {
    expect(recordPane([], [{ title: "A", path: "a" }], true, "Nothing yet.", now)).toEqual({ columns: [{ id: "a", title: "A", width: undefined, optional: undefined }], rows: [], empty: "Nothing yet." });
  });
});

describe("jsonPath", () => {
  it("reads nested fields without regard to case, and lists by position", () => {
    const v = { Command: { Policy: { id: "p" } }, links: [{ symbol: "SPY" }] };
    expect(jsonPath(v, "command.policy.id")).toBe("p");
    expect(jsonPath(v, "links.0.symbol")).toBe("SPY");
    expect(jsonPath(v, "links.1.symbol")).toBeUndefined();
    expect(jsonPath(v, "links.-1")).toBeUndefined();
    expect(jsonPath(v, "links.x")).toBeUndefined();
    expect(jsonPath("text", "a")).toBeUndefined();
    expect(jsonPath(v, "")).toBe(v);
  });
});

describe("wordTone", () => {
  it("colours the words that mean the same in every record", () => {
    expect([wordTone("Ready"), wordTone("FAILED"), wordTone("open"), wordTone("none"), wordTone("other")]).toEqual(["good", "bad", "warn", "dim", "none"]);
  });
});

describe("servicePath", () => {
  it("accepts a path under /v1/", () => {
    expect(servicePath("/v1/cases")).toEqual({ path: "/v1/cases" });
    expect(servicePath("  /v1/exceptions?limit=100  ")).toEqual({ path: "/v1/exceptions?limit=100" });
    expect(servicePath("/v1/market/scan#top")).toEqual({ path: "/v1/market/scan" });
  });

  it("refuses everything else, as the terminal app does", () => {
    for (const bad of ["", "cases", "v1/cases", "/api/home", "/", "/v2/cases", "/V1/cases", "//v1/cases", "https://example.com/v1/cases", "//evil.example/v1/x"]) {
      expect(servicePath(bad), bad).toEqual({ error: "A service path starts with /v1/." });
    }
  });

  it("refuses a path that leaves /v1/ once the browser reads it", () => {
    for (const sneaky of ["/v1/../api/home", "/v1/%2e%2e/api/home", "/v1/a/../../api/home", "/v1/..\\..\\api\\home", "/v1/%2E%2E/%2e%2e/"]) {
      expect(servicePath(sneaky), sneaky).toEqual({ error: "A service path starts with /v1/." });
    }
    expect(servicePath("/v1/a/../b")).toEqual({ path: "/v1/b" });
  });
});
