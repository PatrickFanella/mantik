// Research › Investigations, copied from notesPane in
// internal/cli/tui_sections.go. The rows come from GET /api/investigations
// (web.InvestigationRow); a row opens to its note, read from
// GET /api/investigations/{name} when it opens. TestWebNotesFixture checks
// the rows and the note's lines against Go's.
import { shortTime, unixSeconds } from "@/lib/time";
import { lazy, type Pane, type Row } from "@/table/pane";
import { noteLines, noteTitle, type Investigation } from "./note";

/** InvestigationRow is web.InvestigationRow in internal/web/files.go. */
export interface InvestigationRow {
  name: string;
  at: string;
  symbol: string;
  stock?: string;
  facts: number;
  found: string;
}

export interface InvestigationsAnswer {
  investigations: InvestigationRow[];
}

export function investigationsPane(answer: InvestigationsAnswer, now: Date): Pane {
  return {
    columns: [
      { id: "when", title: "When", width: 13 },
      { id: "stock", title: "Stock", width: 8 },
      { id: "facts", title: "Facts", width: 6, right: true, optional: true },
      { id: "found", title: "What it found" },
    ],
    rows: answer.investigations.map((n): Row => ({
      key: n.name,
      cells: [{ text: shortTime(new Date(n.at), now), tone: "dim", num: unixSeconds(n.at) }, { text: n.symbol }, { text: String(n.facts), num: n.facts }, { text: n.found }],
      detail: {
        title: noteTitle({ symbol: n.symbol, name: n.stock }),
        stock: n.symbol,
        parts: [],
        read: lazy(`/api/investigations/${encodeURIComponent(n.name)}`, (note: Investigation) => [{ lines: noteLines(note) }]),
      },
    })),
    empty: "No investigations yet. Press n to start one.",
  };
}
