// Trading › Forward trials and Trial admissions, copied from
// forwardTrialsPane, trialAdmissionsPane and trialStandingFacts in
// internal/cli/tui_forward_trials.go. TestWebForwardTrialsFixture writes Go's
// rows for testdata/forward-trials.json to testdata/forward-trials-rows.json,
// and forwardTrials.test.ts expects the same rows here.
import type { account, forwardtrial, service } from "@/api/types.gen";
import { shortTime, unixSeconds } from "@/lib/time";
import { compareText, type Cell, type Detail, type Pane, type Row, type Tone } from "@/table/pane";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** minuteTime writes 2 Jan 2006 15:04 in the browser's zone, as the terminal
 * app's detail does. */
export function minuteTime(iso: string): string {
  const t = new Date(iso);
  return `${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()} ${two(t.getHours())}:${two(t.getMinutes())}`;
}

const space = /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const dropped = /[\p{Cc}\p{Cf}\ufffd]/u;

/** plain is words.Plain: runs of space become one space, control and format
 * characters go. */
export function plain(s: string): string {
  let out = "";
  for (const ch of s) {
    if (space.test(ch)) out += " ";
    else if (!dropped.test(ch)) out += ch;
  }
  return out.split(" ").filter(Boolean).join(" ");
}

/** fixed is strconv.FormatFloat(x, 'f', digits, 64): a value exactly halfway
 * rounds to the even digit, where toFixed rounds it up. */
export function fixed(x: number, digits: number): string {
  const half = Math.abs(x) * 2 ** (digits + 1);
  if (Number.isInteger(half) && half % 2 === 1) {
    const lower = Math.floor(Math.abs(x) * 10 ** digits);
    const even = lower % 2 === 0 ? lower : lower + 1;
    return (x < 0 ? "-" : "") + (even / 10 ** digits).toFixed(digits);
  }
  return x.toFixed(digits);
}

/** compact is words.Compact for a count: 999, 1.3K. */
function compact(v: number): string {
  for (const [size, name] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (Math.abs(v) >= size) return fixed(v / size, 1) + name;
  }
  return fixed(v, 0);
}

/** count is words.Plural: "1 fill", "2 fills". */
const count = (n: number, name: string) => `${compact(n)} ${name}${n === 1 ? "" : "s"}`;

/** trimDecimal drops the zeros a stored decimal ends with. */
export function trimDecimal(s: string): string {
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.+$/, "");
  return plain(s);
}

/** usd writes a decimal string as dollars and cents; "-" is not reported. */
export function usd(decimal: string): string {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(decimal);
  if (!m || (m[2] === "" && !m[3])) return "-";
  const frac = m[3] ?? "";
  // Cents, rounded half away from zero as big.Rat's FloatString does.
  let cents = BigInt(m[2] || "0") * 100n + BigInt(frac.slice(0, 2).padEnd(2, "0"));
  if (frac.length > 2 && frac.charCodeAt(2) >= 53) cents += 1n;
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  const sign = m[1] === "-" && /[1-9]/.test(m[2] + frac) ? "-" : "";
  return `${sign}$${whole}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/** holdingsText lists what a sleeve holds, by stock. */
export function holdingsText(h: { [key: string]: string } | null | undefined): string {
  const stocks = Object.keys(h ?? {}).sort(compareText);
  if (stocks.length === 0) return "nothing";
  return stocks.map((s) => `${trimDecimal(h![s])} ${s}`).join(", ");
}

/** scoreText writes a history score to three places. */
export function scoreText(v: number | undefined | null): string {
  return v === undefined || v === null ? "no score" : fixed(v, 3);
}

const noRecord: account.SleeveRecord = { cycles: 0, first_cycle: "", last_cycle: "", orders: 0, open_orders: 0, fills: 0, holdings: null };
const zeroTime = Date.parse("0001-01-01T00:00:00Z");
const isZero = (iso: string) => iso === "" || Date.parse(iso) === zeroTime;

/** trialTargetText says what the sleeve's last cycle aimed for. */
export function trialTargetText(r: account.SleeveRecord): string {
  const t = r.target;
  if (!t) return "no cycle yet";
  if (t.HoldExposure) return "keep what it holds";
  const targets = t.Targets ?? [];
  if (targets.length === 0 && !t.KeepPositions) return "hold nothing";
  const parts = targets.map((w) => `${w.Asset} ${trimDecimal(w.Weight)}`);
  if (t.KeepPositions) parts.push("keep other positions");
  return parts.join(", ");
}

/** trialState is service.TrialStateWith: where a trial is in its life. */
export function trialState(t: forwardtrial.Trial, r: account.SleeveRecord, s: service.TrialStanding | undefined, at: Date): string {
  if (s?.promotion === "promoted") return "qualified";
  const ms = at.getTime();
  if (ms < Date.parse(t.window_start)) return "waiting";
  if (ms < Date.parse(t.window_end)) return "running";
  if (ms < Date.parse(t.outcome_deadline) || r.open_orders > 0 || Object.keys(r.holdings ?? {}).length > 0) return "closing";
  return "finished";
}

/** trialStateTone colours a trial's state. */
export function trialStateTone(state: string): Tone {
  switch (state) {
    case "running":
    case "qualified":
      return "good";
    case "closing":
      return "warn";
    case "finished":
    case "waiting":
      return "dim";
  }
  return "bad";
}

/** trialStandingFacts describes a trial's concluded assessment and what came
 * of it. */
export function trialStandingFacts(s: service.TrialStanding): [string, string][] {
  const out: [string, string][] = [
    ["Result", `${plain(s.status)} (${plain(s.reason)})`],
    ["Assessed", minuteTime(s.at)],
  ];
  if (s.alpha_t && s.critical_t) {
    out.push(["Forward t", `${plain(s.alpha_t)}, needed ${plain(s.critical_t)} with ${count(s.programme_total, "trial")} in the programme`]);
  }
  let promotion = "not promoted";
  if (s.promotion === "promoted") promotion = "promoted to a qualified sleeve on the trial book";
  else if (s.promotion === "demoted" || s.promotion === "retired") promotion = `${s.promotion} by a daily review`;
  out.push(["Promotion", promotion]);
  if (s.review) out.push(["Last review", `${plain(s.review)}, ${s.reviewed_at ? minuteTime(s.reviewed_at) : "—"}`]);
  return out;
}

const facts = (pairs: [string, string][]) => Object.fromEntries(pairs);

function timeCell(iso: string, now: Date): Cell {
  return { text: shortTime(new Date(iso), now), tone: "dim", num: unixSeconds(iso) };
}

/** later orders by time, down to the nanoseconds Date.parse drops. */
function compareInstants(a: string, b: string): number {
  const sub = (iso: string) => {
    const m = /\.(\d+)/.exec(iso);
    return m ? Number(m[1].padEnd(9, "0").slice(3)) : 0;
  };
  return Date.parse(a) - Date.parse(b) || sub(a) - sub(b);
}

const trialNote = "A trial trades paper money with at most 1% of the trial account. Its record is evidence for a later assessment, not proof that the rule works.";
const promotedNote = "A promoted trial trades paper money from the qualified share, up to 20% of the trial account. Its pass is forward evidence on paper, not proof that the rule makes money.";

/** forwardTrialsPane lists the trials, newest admission first. The terminal
 * app's detail also reads the trial's declaration for a "Next cycle" part;
 * that read is not made here. */
export function forwardTrialsPane(r: service.ForwardTrialListing, now: Date): Pane {
  const rows: Row[] = [];
  const trials = [...(r.trials ?? [])].sort((a, b) => compareInstants(b.admitted_at, a.admitted_at));
  for (const t of trials) {
    const book = r.books?.[t.book_id];
    const rec = book?.sleeves?.[t.sleeve_id] ?? noRecord;
    const standing = book?.standings?.[t.sleeve_id];
    let state = trialState(t, rec, standing, now);
    if (book?.unavailable) state = "unknown";
    const symbols = t.symbols ?? [];
    const record: [string, string][] = [
      ["Holds", holdingsText(rec.holdings)],
      ["Last target", trialTargetText(rec)],
      ["Cycles", String(rec.cycles)],
      ["Orders", `${rec.orders}, ${rec.open_orders} still open, ${count(rec.fills, "fill")}`],
    ];
    if (rec.allocation) record.push(["Budget", `${usd(rec.allocation.Budget)} (${plain(rec.allocation.Status)})`]);
    if (!isZero(rec.last_cycle)) record.push(["First cycle", minuteTime(rec.first_cycle)], ["Last cycle", minuteTime(rec.last_cycle)]);
    const unavailable = book?.unavailable;
    const title = `${plain(t.name)} on ${symbols.join(", ")}`;
    const detail: Detail = {
      title,
      parts: [
        {
          value: facts([
            ["State", state],
            ["Theory", `${plain(t.set_id)} #${t.number}, proposed from ${plain(t.symbol)}`],
            ["History score", scoreText(t.score)],
            ["Trial book", plain(t.book_id)],
            ["Sleeve", plain(t.sleeve_id)],
            ["Strategy", plain(t.strategy_id)],
            ["Admitted", minuteTime(t.admitted_at)],
            ["Opens", minuteTime(t.window_start)],
            ["Ends", minuteTime(t.window_end)],
            ["All sold by", minuteTime(t.outcome_deadline)],
          ]),
        },
        { heading: "Forward record", value: facts(unavailable ? [["Book", `unavailable (${plain(unavailable)})`]] : record) },
        ...(standing ? [{ heading: "Assessment", value: facts(trialStandingFacts(standing)) }] : []),
        { heading: "Records", value: facts([["Gate", plain(t.gate_id)], ["Window", plain(t.declaration_id)], ["Assessment plan", plain(t.plan_id)], ["Admission run", plain(t.run_id)]]) },
        { value: { note: standing?.promotion === "promoted" ? promotedNote : trialNote } },
      ],
    };
    rows.push({
      key: t.id,
      cells: [
        { text: plain(t.name) },
        { text: state, tone: trialStateTone(state) },
        { text: plain(symbols.join(" ")) },
        { text: holdingsText(rec.holdings) },
        { text: String(rec.cycles), num: rec.cycles },
        timeCell(t.window_start, now),
      ],
      detail,
    });
  }
  return {
    columns: [
      { id: "trial", title: "Trial" },
      { id: "state", title: "State", width: 9 },
      { id: "stocks", title: "Stocks", width: 18 },
      { id: "holds", title: "Holds", width: 20, optional: true },
      { id: "cycles", title: "Cycles", width: 7, right: true },
      { id: "opens", title: "Opens", width: 12, optional: true },
    ],
    rows,
    empty: "No forward trial is admitted. Admission takes history-check leads onto a trial book; see docs/reference/forward-trials.md.",
  };
}

/** decisionLine is one admission decision, as the terminal app words it. */
function decisionLine(d: forwardtrial.Decision): string {
  const score = d.score === undefined ? "" : ` (score ${scoreText(d.score)})`;
  return `${d.status} ${plain(d.set_id)} #${d.number} on ${(d.symbols ?? []).join(", ")}${score}: ${plain(d.reason)}`;
}

/** trialAdmissionsPane lists each admission run, as the service gives them. */
export function trialAdmissionsPane(r: service.ForwardTrialListing, now: Date): Pane {
  const rows: Row[] = [];
  for (const run of r.runs ?? []) {
    const decisions = run.decisions ?? [];
    const admitted = decisions.filter((d) => d.status === "admitted").length;
    const skipped = decisions.length - admitted;
    const symbols = run.symbols ?? [];
    const num = (n: number): Cell => ({ text: String(n), num: n });
    rows.push({
      key: run.id,
      cells: [timeCell(run.at, now), { text: plain(run.book_id) }, num(admitted), num(skipped), num(run.running), num(symbols.length)],
      detail: {
        title: `Admission run ${plain(run.id)}`,
        parts: [
          {
            value: facts([
              ["Book", plain(run.book_id)],
              ["Ran", minuteTime(run.at)],
              ["Windows open", minuteTime(run.window_start)],
              ["Leads waiting", String(run.leads)],
              ["Trials running after", String(run.running)],
              ["Book's stocks", symbols.join(" ")],
            ]),
          },
          { heading: "Decisions", value: decisions.length > 0 ? decisions.map(decisionLine) : "No new decision: every lead's last recorded decision still stands." },
        ],
      },
    });
  }
  return {
    columns: [
      { id: "run", title: "Run", width: 13 },
      { id: "book", title: "Book", width: 16, optional: true },
      { id: "admitted", title: "Admitted", width: 9, right: true },
      { id: "skipped", title: "Skipped", width: 8, right: true },
      { id: "running", title: "Running", width: 8, right: true },
      { id: "stocks", title: "Stocks", width: 7, right: true },
    ],
    rows,
    empty: "Admission has not run. It runs once a weekday before the trial collector.",
  };
}
