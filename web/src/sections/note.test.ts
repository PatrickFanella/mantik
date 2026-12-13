import { describe, expect, it } from "vitest";
import { fields, noteLines, noteTitle, plain, plainNote, theoryLine, type Investigation } from "./note";
import { investigationsPane, type InvestigationsAnswer } from "./investigations";
import notesFile from "./testdata/notes.json";
import expected from "./testdata/research.json";

const notes = notesFile.notes as unknown as Record<string, Investigation>;
const list = notesFile.list as InvestigationsAnswer["investigations"];

describe("a note's lines", () => {
  it("are the terminal app's, from the title to the last fact", () => {
    for (const name of Object.keys(notes)) {
      // The date is written in the browser's own zone, so only what follows it is compared.
      const lines = plainNote(notes[name]).map((line, i) => (i === 1 ? line.slice(line.indexOf(" · ")) : line));
      expect({ name, lines }).toEqual({ name, lines: expected.investigations.lines[name as keyof typeof expected.investigations.lines] });
    }
  });

  it("writes the date as Go's Mon 2 Jan 2006, 15:04 in the browser's zone", () => {
    const meta = noteLines(notes["20261212T154400Z-NVDA.json"])[0];
    expect(meta.kind).toBe("meta");
    expect(meta.text).toMatch(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 2026, \d\d:\d\d · research note, not trading advice$/);
  });

  it("says the note is research, not advice, even when it holds nothing else", () => {
    const bare: Investigation = { symbol: "QQQ", at: "2026-12-09T20:00:00Z", evidence: null };
    expect(plainNote(bare).slice(0, 1)).toEqual(["QQQ"]);
    expect(noteLines(bare)).toHaveLength(1);
  });

  it("reads a note whose lists are null", () => {
    const sparse: Investigation = { symbol: "X", at: "2026-12-09T20:00:00Z", evidence: null, write_up: { provider: "claude", summary: "S", findings: null, risks: null, questions: null, dropped: 0 } };
    expect(plainNote(sparse).slice(2)).toEqual(["SUMMARY", "S", "Written by claude."]);
  });

  it("writes a title with the company's name", () => {
    expect(noteTitle({ symbol: "NVDA", name: "NVIDIA Corp" })).toBe("NVDA  NVIDIA Corp");
    expect(noteTitle({ symbol: "SPY" })).toBe("SPY");
  });
});

describe("text helpers", () => {
  it("fields words as strings.Fields does, including a no-break space", () => {
    expect(fields("  a \n b\u00a0c\t")).toBe("a b c");
    expect(fields("")).toBe("");
  });

  it("plain drops control and invisible characters as words.Plain does", () => {
    expect(plain("a\u0001b\u200bc\nd\u0085e")).toBe("abc d e");
  });

  it("writes kept and dropped theories", () => {
    const kept = notes["20261212T154400Z-NVDA.json"].theories?.theories ?? [];
    expect(kept.map(theoryLine)).toEqual([
      "1. Weak week, daily rule on NVDA: Buys after a  weak week. [P1, N2]",
      "2. Momentum, weekly momentum recipe on NVDA, AMD: Follows momentum. [P1]",
      "3. Dropped, because its rule looks ahead. Reads tomorrow's price.",
    ]);
  });
});

describe("Research › Investigations rows", () => {
  const pane = investigationsPane({ investigations: list }, new Date("2026-12-12T16:00:00Z"));

  it("have the terminal app's columns, with Facts the one a phone hides", () => {
    expect(pane.columns.map((c) => c.title)).toEqual(["When", "Stock", "Facts", "What it found"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.title)).toEqual(["Facts"]);
    expect(pane.empty).toBe("No investigations yet. Press n to start one.");
  });

  it("give the terminal app's cells, order and numbers", () => {
    const cells = pane.rows.map((r) =>
      r.cells.map((c, i) => ({ text: i === 0 ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })),
    );
    expect(cells).toEqual(expected.investigations.cells);
  });

  it("open to the note, read by file name when the row opens, and link the stock", () => {
    const row = pane.rows[0];
    expect(row.key).toBe("20261212T154400Z-NVDA.json");
    expect(row.detail?.title).toBe("NVDA  NVIDIA Corp");
    expect(row.detail?.stock).toBe("NVDA");
    expect(row.detail?.read?.path).toBe("/api/investigations/20261212T154400Z-NVDA.json");
    const parts = row.detail?.read?.toParts(notes["20261212T154400Z-NVDA.json"]);
    expect(parts).toHaveLength(1);
    expect(parts?.[0]).toHaveProperty("lines");
  });

  it("quote a file name that is not plain", () => {
    const odd = investigationsPane({ investigations: [{ ...list[0], name: "a b#c.json" }] }, new Date());
    expect(odd.rows[0].detail?.read?.path).toBe("/api/investigations/a%20b%23c.json");
  });
});
