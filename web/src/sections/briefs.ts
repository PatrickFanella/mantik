// Research › Daily briefs, copied from briefsPane in
// internal/cli/tui_sections.go. The rows come from GET /api/briefs
// (web.BriefRow); a row opens to its brief, read from GET /api/briefs/{name}
// when it opens. TestWebNotesFixture checks the rows and facts against Go's.
import { shortTime } from "@/lib/time";
import { lazy, type Pane, type Part, type Row } from "@/table/pane";

/** BriefRow is web.BriefRow in internal/web/files.go. */
export interface BriefRow {
  name: string;
  date: string;
  book_id: string;
  equity: string;
  return: string;
}

export interface BriefsAnswer {
  briefs: BriefRow[];
}

/** BriefValue is service.BriefValue: a number as a decimal string, or why
 * there is none. */
interface BriefValue {
  Value?: string;
  Unavailable?: string;
}

/** BriefAnswer is web.Brief in internal/web/files.go. The brief's fields keep
 * Go's names, because service.DailyBrief has no JSON tags. */
export interface BriefAnswer {
  date: string;
  brief: {
    BookID: string;
    AsOf: string;
    Equity: BriefValue;
    BookTWR: BriefValue;
    Cash: BriefValue;
    Deposits: BriefValue;
    Strategies: unknown[] | null;
  };
}

const known = (v: number) => Number.isFinite(v);

/** decimal reads a decimal string; NaN when it is not one, as Go's. */
export function decimal(text: string): number {
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN;
}

/** usd writes a decimal string as dollars and cents, rounding half away from
 * zero as big.Rat does; "-" means it is not a number. */
export function usd(text: string): string {
  const m = /^([+-]?)(\d*)\.?(\d*)$/.exec(text);
  if (!m || (m[2] === "" && m[3] === "")) return "-";
  const frac = (m[3] + "00").slice(0, 3);
  let cents = BigInt(m[2] || "0") * 100n + BigInt(frac.slice(0, 2)) + (frac[2] >= "5" ? 1n : 0n);
  // A negative number that rounds to zero keeps its sign, as Go's.
  const negative = m[1] === "-" && /[1-9]/.test(m[2] + m[3]);
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  cents %= 100n;
  return `${negative ? "-" : ""}$${whole}.${cents.toString().padStart(2, "0")}`;
}

/** percent writes +1.23%, with Go's %.2f: a tie rounds to the even digit. */
export function percent(v: number): string {
  if (!known(v)) return "—";
  if (Math.abs(v) < 0.005) v = 0;
  const a = Math.abs(v);
  let text = a.toFixed(2);
  // toFixed rounds an exact tie up; Go rounds it to even.
  if (Number.isInteger(a * 8) && (a * 8) % 2 === 1) {
    const n = Math.floor(a * 100);
    text = ((n % 2 === 0 ? n : n + 1) / 100).toFixed(2);
  }
  return `${v < 0 ? "-" : "+"}${text}%`;
}

const worth = (v?: string) => (v ? usd(v) : "—");
const change = (twr?: string) => {
  const v = decimal(twr ?? "");
  return known(v) ? percent(v * 100) : "—";
};

export function briefsPane(answer: BriefsAnswer): Pane {
  return {
    columns: [
      { id: "day", title: "Day", width: 12 },
      { id: "equity", title: "Equity", width: 12, right: true },
      { id: "return", title: "Return", width: 10, right: true },
      { id: "book", title: "Paper book" },
    ],
    rows: answer.briefs.map((b): Row => ({
      key: b.name,
      cells: [{ text: b.date }, { text: worth(b.equity) }, { text: change(b.return) }, { text: b.book_id }],
      detail: { title: `Daily brief, ${b.date}`, parts: [], read: lazy(`/api/briefs/${encodeURIComponent(b.name)}`, briefParts) },
    })),
    empty: "No daily brief is saved yet. Start one in Runs.",
  };
}

/** briefParts is what a brief opens to: facts, then the whole record. */
export function briefParts({ brief: b }: BriefAnswer): Part[] {
  return [
    {
      facts: [
        ["Paper book", b.BookID],
        ["Equity", worth(b.Equity?.Value)],
        ["Return", change(b.BookTWR?.Value)],
        ["Cash", worth(b.Cash?.Value)],
        ["Deposits", worth(b.Deposits?.Value)],
        ["Strategies", String(b.Strategies?.length ?? 0)],
        ["Written", shortTime(new Date(b.AsOf))],
      ],
    },
    { heading: "Full record", value: b },
  ];
}
