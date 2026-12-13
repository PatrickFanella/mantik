// Research › Cases, News cases, Questions and Methods, copied from the
// terminal app's recordsOf calls (internal/cli/tui_sections.go: researchCases,
// researchNewsCases, researchQuestions and researchMethods). Each lists one
// field of a service answer with recordPane, so a list with no columns of its
// own guesses them from its first record, as the terminal app does.
// TestWebResearchRecordsFixture writes Go's columns and rows for
// testdata/research-records-input.json to testdata/research-records.json, and
// research-records.test.ts expects the same here.
import type { Pane } from "@/table/pane";
import { jsonPath, recordPane, type RecordColumn } from "./records";

/** RecordListSpec is internal/cli's recordList: a service path, the field of
 * its answer that holds the records, and how they are shown. */
export interface RecordListSpec {
  path: string;
  /** list is the field of the answer that holds the records. */
  list: string;
  newestFirst: boolean;
  empty: string;
  /** columns are the terminal app's own; none means they are guessed. */
  columns?: RecordColumn[];
}

export const researchCases: RecordListSpec = {
  path: "/v1/cases",
  list: "routing",
  newestFirst: true,
  empty: "No research case is open.",
  columns: [
    { title: "Case", path: "id" },
    { title: "Started by", width: 22, optional: true, path: "owner" },
    { title: "Status", width: 10, path: "status" },
    { title: "Matches", width: 8, right: true, optional: true, path: "match_count" },
    { title: "Updated", width: 13, path: "updated_at" },
  ],
};

export const researchNewsCases: RecordListSpec = {
  path: "/v1/news-cases",
  list: "cases",
  newestFirst: true,
  empty: "No news case is retained.",
};

export const researchQuestions: RecordListSpec = {
  path: "/v1/hypotheses",
  list: "questions",
  newestFirst: true,
  empty: "No research question is retained.",
};

export const researchMethods: RecordListSpec = {
  path: "/v1/library",
  list: "methods",
  newestFirst: false,
  empty: "The service has no methods.",
  columns: [
    { title: "Method", path: "id" },
    { title: "Kind", width: 12, path: "definition.entry.kind" },
    { title: "Evidence", width: 24, optional: true, path: "definition.entry.evidenceclass" },
  ],
};

/** recordListPane lists the records of one field of a service answer. */
export function recordListPane(spec: RecordListSpec, answer: unknown, now: Date): Pane {
  const items = jsonPath(answer, spec.list);
  return recordPane(Array.isArray(items) ? items : [], spec.columns, spec.newestFirst, spec.empty, now);
}
