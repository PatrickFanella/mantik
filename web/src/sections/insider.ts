// Social › Insider filings, copied from insiderPane in
// internal/cli/tui_insider.go: the filings the market-wide SEC intake read,
// newest first, then the finished cases they no longer list.
// TestWebSocialFixture writes Go's rows for testdata/social-input.json to
// testdata/social.json, and insider.test.ts expects the same rows here.
import type { secfilings, service, storage } from "@/api/types.gen";
import { plain, plural } from "@/lib/words";
import { timeCell, type Cell, type Pane, type Row, type Tone } from "@/table/pane";

/** What the section reads: the filings, and when the intake is on, the cases
 * it opened and the newest page of the finished ones. */
export interface InsiderAnswer {
  filings: service.SecMarketFilings;
  opened?: storage.SECMarketResearchCatalog;
  archive?: storage.SECMarketArchivePage;
}

// insiderOutcomes in internal/cli/tui_insider.go.
const outcomes: Record<string, string> = {
  case_opened: "started research",
  daily_limit: "over the day's case limit",
  case_capacity: "case room full",
  below_threshold: "bought too little",
  not_insider: "buyer not an insider",
  ten_percent_owner_only: "10% owner only",
  sale_recorded: "sale",
  no_open_market_purchase: "no market purchase",
  amendment_recorded: "amendment",
  unmapped_issuer: "no ticker",
  multi_ticker_issuer: "several tickers",
  symbol_mismatch: "ticker differs",
  stale_disclosure: "filed over a day ago",
  unreadable: "unreadable",
};

/** fixed1 is Go's FormatFloat(v, 'f', 1, 64): an exact tie, which only a
 * quarter can be, goes to the even tenth, where toFixed goes up. */
function fixed1(v: number): string {
  if (Number.isInteger(v * 4) && (v * 4) % 2 === 1) {
    const n = Math.floor(v * 10);
    return ((n % 2 === 0 ? n : n + 1) / 10).toFixed(1);
  }
  return v.toFixed(1);
}

/** shortDollars is service.ShortDollars: $250K, $2.5M. */
export function shortDollars(cents: number): string {
  const d = cents / 100;
  const short = (v: number, unit: string) => "$" + fixed1(v).replace(/\.0$/, "") + unit;
  if (d >= 1e9) return short(d / 1e9, "B");
  if (d >= 1e6) return short(d / 1e6, "M");
  if (d >= 1e3) return "$" + (d / 1e3).toFixed(0) + "K";
  return "$" + d.toFixed(0);
}

/** filingLink is the filing's index page on EDGAR. */
export function filingLink(issuerCik: string | undefined, accession: string): string {
  const cik = (issuerCik ?? "").replace(/^0+/, "");
  if (cik === "" || accession.length !== 20) return "";
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replaceAll("-", "")}/${accession}-index.htm`;
}

const symbolCell = (symbol: string | undefined): Cell => (symbol ? { text: plain(symbol), stocks: [symbol] } : { text: "—" });

function filingRow(m: secfilings.MarketFiling, now: Date): Row {
  let outcome = outcomes[m.outcome];
  let tone: Tone = "dim";
  if (!outcome) outcome = m.outcome.replaceAll("_", " ");
  if (m.outcome === "case_opened") tone = "good";
  else if (m.outcome === "case_capacity" || m.outcome === "unreadable") tone = "warn";
  const bought = m.purchase_cents > 0 ? shortDollars(m.purchase_cents) : "—";
  const owners = m.owners ?? [];
  const facts: Record<string, string> = {};
  if (m.question) facts.Question = m.question;
  facts.Form = m.form;
  facts.Filed = m.accepted_at;
  facts.Read = m.processed_at;
  facts["What happened"] = outcomes[m.outcome] ?? m.outcome;
  owners.forEach((o, i) => {
    let who = (o.roles ?? []).join(", ").replaceAll("_", " ");
    if (o.officer_title) who += ` (${o.officer_title})`;
    facts[i === 0 ? "Owner" : `Owner ${i + 1}`] = `${o.name}, ${who}`.trim();
  });
  if (m.purchase_cents > 0) facts.Bought = `${shortDollars(m.purchase_cents)} in ${plural(m.purchase_shares, "share")}`;
  facts.Sales = plural(m.sales, "transaction");
  facts.Other = plural(m.other_transactions, "transaction");
  if (m.case_id) facts.Case = m.case_id;
  const link = filingLink(m.issuer_cik, m.accession);
  if (link) facts.Link = link;
  return {
    key: m.accession,
    cells: [
      timeCell(m.accepted_at, now),
      symbolCell(m.symbol),
      { text: bought, num: m.purchase_cents / 100 },
      { text: plain(outcome), tone },
      { text: plain(owners.map((o) => o.name).join(", ")) },
    ],
    detail: { title: m.issuer_name || `Form ${m.form} ${m.accession}`, stocks: m.symbol ? [m.symbol] : undefined, parts: [{ value: facts }] },
  };
}

/** archivedRow shows a finished case the recent filings no longer list. */
function archivedRow(c: storage.ArchivedSECMarketCase, now: Date): Row {
  const cmd = c.dispatch.command;
  const facts: Record<string, string> = {
    Question: cmd.question,
    Filed: cmd.accepted_at,
    "Case opened": c.dispatch.at,
    "Case closed": c.case.updated_at,
    Archived: c.archived_at,
    Bought: shortDollars(cmd.purchase_cents),
    Accession: cmd.accession,
    "Document SHA-256": cmd.document_sha256,
    Case: c.dispatch.case_id,
  };
  const link = filingLink(cmd.issuer_cik, cmd.accession);
  if (link) facts.Link = link;
  return {
    key: cmd.accession,
    cells: [timeCell(cmd.accepted_at, now), symbolCell(cmd.symbol), { text: shortDollars(cmd.purchase_cents), num: cmd.purchase_cents / 100 }, { text: "research finished", tone: "dim" }, { text: "" }],
    detail: { title: `Insider purchase of ${cmd.symbol}`, stocks: cmd.symbol ? [cmd.symbol] : undefined, parts: [{ value: facts }] },
  };
}

export function insiderPane({ filings: f, opened, archive }: InsiderAnswer, now: Date): Pane {
  const columns = [
    { id: "filed", title: "Filed", width: 13 },
    { id: "stock", title: "Stock", width: 8 },
    { id: "bought", title: "Bought", width: 9, right: true },
    { id: "what", title: "What happened", width: 26 },
    { id: "who", title: "Who", optional: true },
  ];
  if (!f.configured) {
    return { columns, rows: [], empty: "Insider filings for all stocks are off. Start the service with --sec-market-filings to read them." };
  }
  const o = opened ?? { capacity: 0, records: null, archived: 0 };
  let rule = `An open-market buy of ${shortDollars(f.threshold_cents)} or more by an officer or director starts research, at most ${plural(f.max_cases_per_day, "case")} a day. ${(o.records ?? []).length} of ${o.capacity} cases used.`;
  if (o.archived > 0) rule += ` ${o.archived} finished and archived.`;
  // The service lists filings oldest first.
  const list = f.filings ?? [];
  const rows = list.map((m) => filingRow(m, now)).reverse();
  if (archive) {
    const shown = new Set(list.map((m) => m.accession));
    for (const c of archive.cases ?? []) {
      if (!shown.has(c.dispatch.command.accession)) rows.push(archivedRow(c, now));
    }
  }
  return { columns, rows, empty: "No insider filing has been read yet.", headLines: [[{ text: rule, tone: "dim" }]] };
}
