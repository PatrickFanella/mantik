// Home, copied from the terminal app's Home (internal/cli/home_model.go and
// tui_home.go): what each card says, as text with a tone. TestWebHomeFixture
// writes some overviews and Go's answers to testdata/home.json, and
// home.test.ts expects the same here, in the UTC zone.
import type { alpaca, hostinfo, overview } from "@/api/types.gen";
import { tabs } from "@/layout/tabs";
import { price, until } from "@/lib/format";
import { compact, decimal, known, percent, percentMove, plainText, plural, signedDollars, trimDecimal, usd } from "@/lib/money";
import { phaseAt, type Phase } from "@/lib/market";
import { shortTime } from "@/lib/time";

/** Tone is the overview's word for how a line is drawn; none has no word. */
export type Tone = "good" | "warn" | "bad" | "dim" | "";

export interface HomeFact {
  label: string;
  text: string;
  tone?: Tone;
}

export interface HomeQuote {
  symbol: string;
  price: string;
  move: string;
  tone: Tone;
}

export interface HomeModel {
  /** headline is the account summary on the top line. */
  headline: string[];
  account: { title: string; note?: string; note_tone?: Tone; facts: HomeFact[] };
  markets: { quotes: HomeQuote[]; more?: string };
  book?: { title: string; holds: { symbol: string; shares: string }[]; facts: HomeFact[]; state: string; state_tone: Tone };
  windows: {
    windows: { head: string; state: string; tone: Tone; facts: HomeFact[] }[];
    next_run?: string;
    safety?: string;
    safety_tone?: Tone;
    last_run?: string;
  };
  posts?: { following: string; latest: string[] };
  movers: HomeQuote[];
  data?: { feeds: HomeFact[]; lines: string[] };
  services: HomeFact[];
  notes: { at: string; symbol: string; text: string }[];
}

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
const hm = (t: Date) => `${two(t.getHours())}:${two(t.getMinutes())}`;

/** clockDay writes "Mon 15:04", Go's localClock. */
export const clockDay = (t: Date) => `${days[t.getDay()]} ${hm(t)}`;
/** dateTime writes "Mon 2 Jan 15:04". */
export const dateTime = (t: Date) => `${days[t.getDay()]} ${t.getDate()} ${months[t.getMonth()]} ${hm(t)}`;
/** date writes "2 Jan 2006". */
export const date = (t: Date) => `${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()}`;

/** moveWord is the tone of a gain or a loss. */
export function moveWord(v: number): Tone {
  if (!known(v) || (v > -0.005 && v < 0.005)) return "dim";
  return v > 0 ? "good" : "bad";
}

/** phase is the part of the trading day. Alpaca's clock decides regular
 * hours, because it knows the days that close early. */
function phase(status: alpaca.PaperAccountStatus, now: Date): Phase {
  if (status.market_open) return "regular hours";
  const p = phaseAt(now);
  return p === "regular hours" ? "after hours" : p;
}

/** marketWord is the market's state for the line at the top of every page. */
export function marketWord(p: Phase): string {
  switch (p) {
    case "regular hours":
      return "market open";
    case "closed":
      return "market closed";
    case "overnight":
      return "overnight trading";
  }
  return p;
}

function marketState(status: alpaca.PaperAccountStatus, now: Date): string {
  const p = phase(status, now);
  switch (p) {
    case "regular hours":
      return `open until ${clockDay(new Date(status.next_close))}`;
    case "closed":
      return `closed, opens ${clockDay(new Date(status.next_open))}`;
    case "overnight":
      return `overnight trading, opens ${clockDay(new Date(status.next_open))}`;
  }
  return `${p}, opens ${clockDay(new Date(status.next_open))}`;
}

function accountText(a: overview.Account, now: Date): HomeModel["account"] {
  if (!a.configured) return { title: "Paper account", note: "The service was started without an Alpaca paper account.", note_tone: "dim", facts: [] };
  if (a.failure) return { title: "Alpaca paper account", note: a.failure, note_tone: "bad", facts: [] };
  const s = a.status;
  const equity = decimal(s.equity);
  const move = percentMove(decimal(s.last_equity), equity);
  const dollars = equity - decimal(s.last_equity);
  const status = s.status.toLowerCase() + (s.blocked ? ", trading blocked" : "");
  const today = known(move) ? `${signedDollars(dollars)} (${percent(move)})` : "—";
  return {
    title: "Alpaca paper account",
    facts: [
      { label: "Equity", text: usd(s.equity) },
      { label: "Last move", text: today, tone: moveWord(move) },
      { label: "Cash", text: usd(s.cash) },
      { label: "Buying power", text: usd(s.buying_power) },
      { label: "Holdings", text: compact((s.positions ?? []).length) },
      { label: "Market", text: marketState(s, now) },
      { label: "Status", text: status },
    ],
  };
}

function headline(o: overview.Overview): string[] {
  const out: string[] = [];
  const a = o.account;
  if (a.configured && !a.failure) {
    let text = usd(a.status.equity);
    const move = percentMove(decimal(a.status.last_equity), decimal(a.status.equity));
    if (known(move)) text += ` ${percent(move)}`;
    out.push(text, marketWord(phase(a.status, new Date(o.at))));
  }
  const n = (o.attention ?? []).length;
  if (n > 0) out.push(`⚠ ${compact(n)}`);
  return out;
}

function quote(q: overview.Quote): HomeQuote {
  const move = q.move ?? NaN;
  return { symbol: q.symbol, price: price(q.price), move: percent(move), tone: moveWord(move) };
}

function windowsText(o: overview.Overview, now: Date): HomeModel["windows"] {
  const out: HomeModel["windows"] = {
    windows: (o.windows ?? []).map((w) => ({
      head: `${w.rehearsal ? "Rehearsal" : "Window"} ${w.id}`,
      state: w.state,
      tone: w.tone as Tone,
      facts: [
        { label: "Strategy", text: w.strategy },
        { label: "Trades", text: `${date(new Date(w.start))} to ${date(new Date(w.entry_end))}` },
      ],
    })),
  };
  const timer = (o.services ?? []).find((u) => u.next && u.unit === "mantik-qual-collect.timer");
  if (timer?.next) out.next_run = `${dateTime(new Date(timer.next))}, ${until(Date.parse(timer.next) - Date.parse(o.at))}`;
  const closed = o.account.configured && !o.account.failure && !o.account.status.market_open;
  if (o.safety.current) [out.safety, out.safety_tone] = ["checks pass", "good"];
  else if (o.safety.text && closed) out.safety = "waits for regular hours"; // there are no prices to check with
  else if (o.safety.text) [out.safety, out.safety_tone] = [o.safety.text, "bad"];
  if (o.last_run) out.last_run = `${o.last_run.state} at ${shortTime(new Date(o.last_run.at), now)}`;
  return out;
}

/** unitState says in words what a background service is doing. */
function unitState(u: hostinfo.Unit): [string, Tone] {
  const timer = u.unit.endsWith(".timer");
  const down = u.docker ? u.active !== "active" || u.sub.includes("unhealthy") : u.unit === "mantik-supervisor.service" || u.unit === "mantik-safety-quotes.service" || timer ? u.active !== "active" : u.active === "failed";
  if (down) return [`${u.active} (${u.sub})`, "bad"];
  if (u.docker) return [u.sub.toLowerCase(), "good"];
  if (timer && u.next) return [`next run ${clockDay(new Date(u.next))}`, "good"];
  if ((u.active === "active" && !timer) || (u.active === "activating" && u.timed)) return ["running", "good"];
  if (u.timed && u.active === "inactive") return ["waits for its next run", "dim"];
  return [`${u.active} (${u.sub})`, "dim"];
}

/** homeModel writes the overview's cards. now is the clock the page is drawn
 * at, for the day a time falls on. */
export function homeModel(o: overview.Overview, now: Date): HomeModel {
  const m: HomeModel = {
    headline: headline(o),
    account: accountText(o.account, now),
    markets: { quotes: [] },
    windows: windowsText(o, now),
    movers: [],
    services: [],
    notes: [],
  };
  const quotes = o.markets.quotes ?? [];
  quotes.forEach((q, i) => {
    if (i < 10) m.markets.quotes.push(quote(q));
    else if (i === 10) m.markets.more = `and ${quotes.length - i} more in Stocks`;
  });
  if (o.book) {
    const v = o.book.view;
    const holds = Object.keys(v.Positions ?? {})
      .sort()
      .map((symbol) => ({ symbol, shares: trimDecimal(v.Positions![symbol]) }));
    const equity = v.EquityUnavailable ? `unknown (${plainText(v.EquityUnavailable).replaceAll("_", " ")})` : usd(v.Equity);
    m.book = {
      title: `Paper book ${v.Config.ID}`,
      holds,
      facts: [
        { label: "Equity", text: equity },
        { label: "Cash", text: usd(v.Cash) },
        { label: "Holds", text: holds.map((h) => `${h.symbol} ${h.shares}`).join(", ") || "nothing" },
        { label: "Strategies", text: compact((v.Sleeves ?? []).length) },
      ],
      state: o.book.state,
      state_tone: o.book.tone as Tone,
    };
  }
  if (o.posts) {
    m.posts = { following: `Following ${plural(o.posts.following, "account")}`, latest: (o.posts.latest ?? []).map((p) => `${shortTime(new Date(p.at), now)}  ${p.account}: ${p.text}`) };
  }
  const movers = o.markets.movers ?? [];
  if (movers.length >= 10) m.movers = [...movers.slice(0, 4), ...movers.slice(-4)].map(quote);
  if (o.data) {
    m.data = { feeds: (o.data.feeds ?? []).map((f) => ({ label: f.label, text: f.state, tone: f.tone as Tone })), lines: [] };
    if (o.data.prices) m.data.lines.push(`${plural(o.data.prices.stocks, "stock")} with daily prices, to ${o.data.prices.last}`);
    for (const r of o.data.cash_rates ?? []) m.data.lines.push(`Cash rate ${trimDecimal(r.percent)}% on ${r.last}`);
  }
  for (const u of o.services ?? []) {
    const [text, tone] = unitState(u);
    m.services.push({ label: u.unit.replace(/^mantik-/, ""), text, tone });
  }
  m.notes = (o.investigations ?? []).map((n) => ({ at: shortTime(new Date(n.at), now), symbol: n.symbol, text: n.text }));
  return m;
}

/** placeLink finds the web page of an attention item's place, which names a
 * tab and a section by their titles. A tab without a section opens its first.
 * It is undefined for an item with no place or one the terminal app has not
 * got. */
export function placeLink(place: overview.Place | undefined): { tab: string; section: string } | undefined {
  if (!place?.tab) return undefined;
  const tab = tabs.find((t) => t.title === place.tab);
  const section = place.section ? tab?.sections.find((s) => s.title === place.section) : tab?.sections[0];
  return tab && section ? { tab: tab.id, section: section.id } : undefined;
}

/** topLine is the summary above Home's cards: the account's, and always the
 * market's session. The terminal app shows the session only beside an
 * account it could read; the web page adds it from the exchange calendar when
 * there is none, so the top line never leaves it out. */
export function topLine(model: HomeModel, o: overview.Overview, now: Date): string[] {
  if (o.account.configured && !o.account.failure) return model.headline;
  return [marketWord(phaseAt(now)), ...model.headline];
}
