// Trading › Decisions, copied from decisionsPane and recordPane in
// internal/cli. It joins three lists the service keeps, each as the terminal
// app reads them; a list the service does not offer (a 404) is null.
// testdata/trading.json holds Go's rows for the same answers (windows.ts).
import { jsonTime, scalarText } from "@/lib/fields";
import { wordTone } from "@/lib/money";
import { shortTime } from "@/lib/time";
import type { Cell, Column, Pane, Row } from "@/table/pane";
import { jsonPath } from "./trading-words";

/** decisionPaths are the service routes Decisions reads, in the terminal app's
 * order, with the names a list of that kind's records may be kept under. */
export const decisionParts = [
  { kind: "decision", path: "/v1/paper-decisions", list: "proposals|decisions|records|items" },
  { kind: "outcome", path: "/v1/paper-outcomes", list: "outcomes|records|items" },
  { kind: "attribution", path: "/v1/paper-attribution", list: "rows" },
] as const;

interface RecordColumn extends Column {
  /** path is one or more JSON paths, the first with a value is shown. */
  path: string;
}

const columns: RecordColumn[] = [
  { id: "record", title: "Record", width: 12, path: "record" },
  { id: "id", title: "ID", path: "id|decision_id|outcome_id|command.id" },
  { id: "action", title: "Action", width: 14, optional: true, path: "action|status|outcome|command.action" },
  { id: "when", title: "When", width: 13, path: "at|finalized_at|recorded_at|created_at|decided_at" },
];

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

// recordRow builds a row from one record, as recordRow in tui_json.go does.
function recordRow(record: unknown, index: number, now: Date): Row {
  const row: Row = { key: String(index), cells: [], detail: { title: "", parts: [{ value: record }] } };
  columns.forEach((c, i) => {
    let v: unknown;
    for (const path of c.path.split("|")) {
      v = jsonPath(record, path);
      if (v !== undefined && v !== null && v !== "") break;
    }
    const t = typeof v === "string" ? jsonTime(v) : undefined;
    if (t) {
      row.cells.push({ text: shortTime(t, now), tone: "dim", num: Math.floor(t.getTime() / 1000) });
      return;
    }
    let text = scalarText(v);
    const ok = text !== undefined;
    if (text === undefined) text = Array.isArray(v) ? String(v.length) : "…";
    const cell: Cell = { text, tone: wordTone(text) };
    if (typeof v === "number") cell.num = v;
    row.cells.push(cell);
    if (i === 0 && ok && text !== "—") row.key = text;
  });
  return row;
}

/** decisionsPane lists the records of decisionParts, newest first. answers
 * holds each route's answer in order. */
export function decisionsPane(answers: unknown[], now: Date): Pane {
  const items: unknown[] = [];
  decisionParts.forEach((part, i) => {
    const answer = answers[i];
    if (answer === null || answer === undefined) return;
    for (const list of part.list.split("|")) {
      const found = jsonPath(answer, list);
      if (!Array.isArray(found)) continue;
      for (const item of found) if (isObject(item)) items.push({ record: part.kind, ...item });
    }
  });
  const rows = items.map((item, i) => recordRow(item, i, now));
  const seen = new Map<string, number>();
  for (const row of rows) {
    const n = (seen.get(row.key) ?? 0) + 1;
    seen.set(row.key, n);
    if (n > 1) row.key += ` #${n}`;
    row.detail = { title: row.key, parts: row.detail?.parts ?? [] };
  }
  rows.reverse();
  return {
    columns: columns.map((c) => ({ id: c.id, title: c.title, width: c.width, optional: c.optional })),
    rows,
    empty: "No decision is finalized yet. Open trading windows and their decisions appear here.",
  };
}
