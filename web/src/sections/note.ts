// A saved investigation as the terminal app lays it out (stockNoteLines in
// internal/cli/investigate.go), without the wrapping the browser does. The
// types are hostinfo.Investigation (internal/hostinfo/files.go) as
// GET /api/investigations/{name} writes it. TestWebNotesFixture checks the
// lines against Go's.
import type { theory } from "@/api/types.gen";
import { longDay } from "@/lib/time";
import type { NoteLine } from "@/table/pane";

export interface Evidence {
  id: string;
  kind: string;
  at?: string;
  source: string;
  text: string;
  url?: string;
}

export interface Finding {
  text: string;
  evidence: string[] | null;
}

export interface WriteUp {
  provider: string;
  model?: string;
  summary: string;
  findings: Finding[] | null;
  risks: Finding[] | null;
  questions: string[] | null;
  /** dropped counts statements left out because they cited no evidence. */
  dropped: number;
  /** theories are the proposals as written; only their number is shown. */
  theories?: unknown[] | null;
  unread_theories?: number;
}

export interface Investigation {
  symbol: string;
  name?: string;
  question?: string;
  at: string;
  evidence: Evidence[] | null;
  missing?: Record<string, string> | null;
  write_up?: WriteUp | null;
  write_up_failure?: string;
  theories?: theory.Summary | null;
  theories_failure?: string;
  tried_theories?: string[] | null;
}

// Go's unicode.IsSpace.
const space = /[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const spaces = new RegExp(space.source, "g");

/** fields joins a text's words with single spaces, as strings.Fields does in
 * Go's wrapText. */
export function fields(s: string): string {
  return s.split(space).filter(Boolean).join(" ");
}

/** plain is words.Plain: line breaks and tabs become spaces, control and
 * invisible direction characters are dropped. */
export function plain(s: string): string {
  return fields(s.replace(spaces, " ").replace(/[\p{Cc}\p{Cf}�]/gu, ""));
}

const count = (n: number) => (n === 1 ? "1 theory" : `${n} theories`);
const kind = (k?: string) => (k === "expression" ? "rule" : `${k ?? ""} recipe`);

/** theoryLine is the line of a theory the service recorded. */
export function theoryLine(t: theory.Theory): string {
  if (t.status === "dropped") return `${t.number}. Dropped, because ${t.dropped ?? ""}. ${t.reason}`;
  return `${t.number}. ${t.name ?? ""}, ${t.cadence ?? ""} ${kind(t.kind)} on ${(t.symbols ?? []).join(", ")}: ${t.reason} [${(t.evidence ?? []).join(", ")}]`;
}

/** noteTitle is the symbol and the company's name. */
export function noteTitle(n: Pick<Investigation, "symbol" | "name">): string {
  return n.name ? `${n.symbol}  ${n.name}` : n.symbol;
}

/** noteLines lays out what follows the title: the date, the question, the
 * write-up and the numbered facts. Empty paragraphs are left out. */
export function noteLines(v: Investigation): NoteLine[] {
  const out: NoteLine[] = [];
  const text = (t: string) => {
    const words = fields(t);
    if (words) out.push({ kind: "text", text: words });
  };
  const heading = (t: string) => out.push({ kind: "heading", text: t.toUpperCase() });
  const bullet = (t: string) => out.push({ kind: "bullet", text: fields(t) });
  out.push({ kind: "meta", text: `${longDay(new Date(v.at))} · research note, not trading advice` });
  if (v.question) text("You asked: " + v.question);
  const w = v.write_up;
  if (w) {
    heading("Summary");
    text(w.summary);
    for (const [name, list] of [
      ["What stands out", w.findings],
      ["Risks", w.risks],
    ] as const) {
      if (list && list.length > 0) {
        heading(name);
        for (const f of list) bullet(`${f.text} [${(f.evidence ?? []).join(", ")}]`);
      }
    }
    if (w.questions && w.questions.length > 0) {
      heading("Find out next");
      for (const q of w.questions) bullet(q);
    }
    const proposed = w.theories?.length ?? 0;
    const unread = w.unread_theories ?? 0;
    if (proposed + unread > 0) {
      heading("Theories");
      if (v.theories) for (const t of v.theories.theories ?? []) bullet(theoryLine(t));
      else if (v.theories_failure) text(`${count(proposed)} proposed but not recorded: ${v.theories_failure}`);
      else text(`${count(proposed)} proposed and not yet recorded.`);
      if (unread > 0) text(`${count(unread)} not in the requested form were left out.`);
    }
    let written = "Written by " + w.provider;
    if (w.model) written += ` (${w.model})`;
    if (w.dropped > 0) written += `; ${w.dropped} statements without evidence were left out`;
    text(written + ".");
  } else if (v.write_up_failure) {
    text("No write-up: " + v.write_up_failure);
  }
  for (const [k, name] of [
    ["price", "Prices"],
    ["news", "News"],
    ["event", "Corporate actions"],
    ["post", "Posts"],
  ] as const) {
    let first = true;
    for (const e of v.evidence ?? []) {
      if (e.kind !== k) continue;
      if (first) {
        heading(name);
        first = false;
      }
      out.push({ kind: "item", text: fields(k === "price" ? `${e.id}  ${e.text}` : `${e.id}  ${e.at ?? ""}  ${e.source}: ${e.text}`) });
    }
  }
  if (v.tried_theories && v.tried_theories.length > 0) {
    heading("Theories already tried on " + v.symbol);
    for (const line of v.tried_theories) bullet(line);
  }
  const missing = Object.keys(v.missing ?? {}).sort();
  if (missing.length > 0) {
    heading("Could not be read");
    for (const part of missing) bullet(`${part}: ${plain(v.missing?.[part] ?? "")}`);
  }
  return out;
}

/** plainNote writes a note's lines as the terminal app prints them with no
 * wrapping and no blank lines. The tests compare it with Go's. */
export function plainNote(v: Investigation): string[] {
  const marks = { text: "", meta: "", heading: "", bullet: "  • ", item: "  " };
  return [noteTitle(v), ...noteLines(v).map((l) => marks[l.kind] + l.text)];
}
