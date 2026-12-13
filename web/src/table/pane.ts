// A section's table, shaped like the terminal app's tuiPane
// (internal/cli/tui.go): columns, rows of plain cells each with one tone, and
// what each row opens to. A later section ports its Go loader to a function
// that returns a Pane.

/** Tone carries the terminal app's meaning; colours come from the theme. */
export type Tone = "none" | "dim" | "good" | "bad" | "warn";

export interface Cell {
  text: string;
  tone?: Tone;
  /** num sorts the column numerically, as Go's numeric cells do. */
  num?: number;
}

export interface Column {
  /** id names the column in the URL (sort=<id>). */
  id: string;
  title: string;
  /** width in characters; none shares what is left. */
  width?: number;
  right?: boolean;
  /** optional columns are hidden on narrow screens, as the terminal app drops them first. */
  optional?: boolean;
}

/** NoteLine is one line of a note's plain text, laid out as the terminal app's
 * stockNoteLines does, without the wrapping the browser does itself. */
export type NoteLine = {
  kind: "text" | "meta" | "heading" | "bullet" | "item";
  text: string;
};

/** Part is one block of an opened row: a record drawn by the generic field
 * viewer, labelled facts, or lines of text. */
export type Part =
  | { heading?: string; value: unknown }
  | { heading?: string; facts: [label: string, text: string][] }
  | { heading?: string; lines: NoteLine[] };

/** Detail is what an opened row shows: a title, then parts, each under an
 * optional heading. */
export interface Detail {
  title: string;
  parts: Part[];
  /** stock links the row to that stock's page. */
  stock?: string;
  /** read is a record the row's own route answers. It is read once when the
   * row opens, and what toParts makes of it follows the parts. */
  read?: { path: string; toParts: (data: unknown) => Part[] };
}

/** lazy describes a record to read when its row opens. */
export function lazy<T>(path: string, toParts: (data: T) => Part[]): NonNullable<Detail["read"]> {
  return { path, toParts: toParts as (data: unknown) => Part[] };
}

export interface Row {
  /** key names the row in the URL (row=<key>). */
  key: string;
  cells: Cell[];
  detail?: Detail;
}

export interface Pane {
  columns: Column[];
  rows: Row[];
  /** empty is said instead of a table without rows. */
  empty: string;
}

/** rowText is what the filter searches: the key and every cell. */
export function rowText(r: Row): string {
  return [r.key, ...r.cells.map((c) => c.text)].join(" ").toLowerCase();
}

/** matches is the terminal app's filter: every word must appear in the row. */
export function matches(r: Row, filter: string): boolean {
  const text = rowText(r);
  return filter
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w));
}

/** compareText orders strings as Go's strings.Compare does for most text. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** numericColumn reports whether a column sorts by number: some row has a
 * number in it. Rows without one then sort last either way. */
export function numericColumn(pane: Pane, index: number): boolean {
  return pane.rows.some((r) => r.cells[index]?.num !== undefined);
}
