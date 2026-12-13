// Records, copied from the terminal app (internal/cli/tui_json.go and
// tui_sections.go): a list of records of any kind becomes a table whose
// columns are guessed from its first record, and Records › Opened shows the
// largest list in a service answer. TestWebRecordsFixture writes Go's columns
// and rows for testdata/records-input.json to testdata/records.json, and
// records.test.ts expects the same here.
import { fieldName, jsonTime, scalarText } from "@/lib/fields";
import { shortTime } from "@/lib/time";
import type { Cell, Column, Pane, Row, Tone } from "@/table/pane";

/** RecordColumn picks one value out of each record. A path such as
 * "command.policy.id" reads nested fields, and "a|b" takes the first path that
 * has a value. A column with no path shows the whole record. */
export interface RecordColumn {
  title: string;
  /** width in characters; none shares what is left. */
  width?: number;
  /** right aligns the column, for numbers. */
  right?: boolean;
  optional?: boolean;
  path: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const hexDigest = /^[0-9a-f]{40,64}$/;

/** jsonPath reads a value such as "command.policy.id". Names ignore case, and
 * a list is read by position. */
export function jsonPath(v: unknown, path: string): unknown {
  if (path === "") return v;
  for (const part of path.split(".")) {
    if (Array.isArray(v)) {
      const i = /^[+-]?\d+$/.test(part) ? Number.parseInt(part, 10) : NaN;
      if (!Number.isSafeInteger(i) || i < 0 || i >= v.length) return undefined;
      v = v[i];
    } else if (isObject(v)) {
      const key = Object.keys(v).find((k) => k.toLowerCase() === part.toLowerCase());
      v = key === undefined ? undefined : v[key];
    } else {
      return undefined;
    }
  }
  return v;
}

/** wordTone colours a few words that mean the same in every record. */
export function wordTone(s: string): Tone {
  switch (s.toLowerCase()) {
    case "ready":
    case "resolved":
    case "completed":
    case "passed":
    case "pass":
    case "admitted":
    case "active":
    case "current":
    case "filled":
    case "accepted":
      return "good";
    case "failed":
    case "failure":
    case "error":
    case "rejected":
    case "unavailable":
    case "halted":
    case "blocked":
      return "bad";
    case "open":
    case "degraded":
    case "missed":
    case "warning":
    case "expired":
    case "pending":
      return "warn";
    case "—":
    case "none":
    case "not_configured":
      return "dim";
  }
  return "none";
}

const utf8Length = (s: string) => new TextEncoder().encode(s).length;

/** guessColumns chooses columns for records of an unknown kind, from the
 * first one: an identity, a state, some short facts and a time. */
export function guessColumns(records: unknown[]): RecordColumn[] {
  if (records.length === 0) return [];
  const leaves: { path: string; v: unknown }[] = [];
  const flatten = (v: unknown, path: string, depth: number) => {
    if (!isObject(v)) {
      leaves.push({ path, v });
      return;
    }
    if (depth > 2) return;
    for (const [key, inner] of Object.entries(v)) flatten(inner, path === "" ? key : `${path}.${key}`, depth + 1);
  };
  flatten(records[0], "", 0);
  const last = (path: string) => path.slice(path.lastIndexOf(".") + 1);
  const used = new Set<string>();
  const pick = (title: string, width: number | undefined, match: (name: string, v: unknown) => boolean): RecordColumn | undefined => {
    for (const l of leaves) {
      if (!used.has(l.path) && l.path !== "" && match(last(l.path).toLowerCase(), l.v)) {
        used.add(l.path);
        return { title: title || fieldName(last(l.path)), width, path: l.path };
      }
    }
    return undefined;
  };
  const out: RecordColumn[] = [];
  const add = (c: RecordColumn | undefined) => {
    if (c) out.push(c);
  };
  add(pick("id", undefined, (n, v) => typeof v === "string" && n === "id"));
  if (out.length === 0) add(pick("", undefined, (n, v) => typeof v === "string" && n.endsWith("id") && n !== "receiver_id"));
  add(pick("", 16, (n) => n === "status" || n === "state" || n === "action" || n === "kind"));
  for (let i = 0; i < 2; i++) {
    add(
      pick("", 18, (n, v) => {
        return (
          typeof v === "string" &&
          jsonTime(v) === undefined &&
          v !== "" &&
          utf8Length(v) < 40 &&
          !hexDigest.test(v) &&
          n !== "schema" &&
          n !== "authority" &&
          !n.endsWith("receiver_id")
        );
      }),
    );
  }
  add(pick("", 13, (_, v) => typeof v === "string" && jsonTime(v) !== undefined));
  return out.map((c, i) => (i > 1 ? { ...c, optional: true } : c));
}

/** timeCell is the terminal app's timeCell: a dim time that sorts by its second. */
function timeCell(t: Date, now: Date): Cell {
  return { text: shortTime(t, now), tone: "dim", num: Math.floor(t.getTime() / 1000) };
}

/** recordRow builds a table row from one record. */
function recordRow(record: unknown, columns: RecordColumn[], index: number, now: Date): Row {
  let key = String(index);
  const cells: Cell[] = [];
  columns.forEach((c, i) => {
    let v: unknown;
    for (const path of c.path.split("|")) {
      v = jsonPath(record, path);
      if (v !== undefined && v !== null && v !== "") break; // the first path that has a value
    }
    const when = typeof v === "string" ? jsonTime(v) : undefined;
    if (when) {
      cells.push(timeCell(when, now));
      return;
    }
    let text = scalarText(v);
    const ok = text !== undefined;
    if (text === undefined) text = Array.isArray(v) ? String(v.length) : "…";
    const cell: Cell = { text, tone: wordTone(text) };
    if (typeof v === "number" && Number.isFinite(v)) cell.num = v;
    cells.push(cell);
    if (i === 0 && ok && text !== "—") key = text;
  });
  return { key, cells, detail: { title: key, parts: [{ value: record }] } };
}

/** recordPane lists records as a table. Without columns it guesses them. A
 * list read as newest last is shown newest first when newestFirst is set. */
export function recordPane(items: unknown[], columns: RecordColumn[] | undefined, newestFirst: boolean, empty: string, now: Date): Pane {
  let cols = columns ?? guessColumns(items);
  if (cols.length === 0) cols = [{ title: "Record", path: "" }];
  const seen = new Map<string, number>();
  const rows = items.map((item, i) => {
    const row = recordRow(item, cols, i, now);
    const n = (seen.get(row.key) ?? 0) + 1;
    seen.set(row.key, n);
    if (n > 1) {
      row.key += ` #${n}`;
      if (row.detail) row.detail.title = row.key;
    }
    return row;
  });
  if (newestFirst) rows.reverse();
  // A column's id names it in the URL, so each needs its own.
  const ids = new Set<string>();
  const columnsOut: Column[] = cols.map((c, i) => {
    let id = c.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "column";
    if (ids.has(id)) id = `${id}-${i}`;
    ids.add(id);
    return { id, title: c.title, width: c.width, right: c.right, optional: c.optional };
  });
  return { columns: columnsOut, rows, empty };
}

/** largestList finds the list of records a service answer is mostly made of:
 * the longest list whose first item is a record, the first when lists tie. It
 * is undefined unless the list holds at least two records. rest is every other
 * field of the answer. */
export function largestList(answer: unknown): { name: string; items: unknown[]; rest: [string, unknown][] } | undefined {
  const entries = isObject(answer) ? Object.entries(answer) : [];
  let best: unknown[] = [];
  let name = "";
  for (const [key, value] of entries) {
    if (Array.isArray(value) && value.length > best.length && isObject(value[0])) {
      best = value;
      name = key;
    }
  }
  if (best.length < 2) return undefined;
  return { name, items: best, rest: entries.filter(([key]) => key !== name) };
}

/** openedPane shows the largest list in an answer as a table, with the rest of
 * the answer as one more row. It is undefined when no list holds two records:
 * the whole answer is then shown as one record. */
export function openedPane(answer: unknown, now: Date): Pane | undefined {
  const list = largestList(answer);
  if (!list) return undefined;
  const pane = recordPane(list.items, undefined, false, "", now);
  if (list.rest.length > 0) {
    pane.rows.push({
      key: "everything else",
      cells: [{ text: "everything else in this answer", tone: "dim" }],
      detail: { title: "Everything else in this answer", parts: [{ value: Object.fromEntries(list.rest) }] },
    });
  }
  return pane;
}

/** PathCheck is a service path ready to read, or why it cannot be. */
export type PathCheck = { path: string } | { error: string };

const notServicePath = "A service path starts with /v1/.";

/** servicePath accepts only a path under /v1/. The path is read as the browser
 * would (so /v1/../api/home is /api/home) and refused when that leaves /v1/,
 * so nothing outside the service's routes is requested. */
export function servicePath(input: string): PathCheck {
  const text = input.trim();
  if (!text.startsWith("/v1/")) return { error: notServicePath };
  const base = "http://mantik.invalid";
  let url: URL;
  try {
    url = new URL(text, base);
  } catch {
    return { error: notServicePath };
  }
  if (url.origin !== base || !url.pathname.startsWith("/v1/")) return { error: notServicePath };
  return { path: url.pathname + url.search };
}
