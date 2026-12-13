// What the stock page says, copied from the terminal app's stockLines and
// stockChart (internal/cli/tui_stocks.go). A component draws the result.
import type { alpaca, service } from "@/api/types.gen";
import { ServiceError } from "@/lib/api";
import { shortTime } from "@/lib/time";
import type { Tone } from "@/table/pane";
import { measureStock, percent, percentMove, plainText, price, stockFacts } from "./measures";

/** stockEverySeconds is how often one stock is read again: the terminal app
 * reads an open stock again after a minute (loadDetail), and the service keeps
 * its answer for a minute (marketStockAge). */
export const stockEverySeconds = 60;

/** isSymbol is alpaca.ValidStockSymbol. */
export const isSymbol = (s: string) => /^[A-Z][A-Z0-9.-]{0,19}$/.test(s);

/** moveTone is the terminal app's moveTone: green up, red down, grey flat. */
export function moveTone(v: number): Tone {
  if (!Number.isFinite(v) || (v > -0.005 && v < 0.005)) return "dim";
  return v > 0 ? "good" : "bad";
}

export interface ChartPoint {
  /** time is the session's date, YYYY-MM-DD. */
  time: string;
  value: number;
}

export interface StockChart {
  own: ChartPoint[];
  /** market is SPY started from the same price; empty for SPY itself or without data. */
  market: ChartPoint[];
  /** tone is how the year went: the line is green, red or grey. */
  tone: Tone;
  caption: string;
}

/** stockChart is a year of closes, with SPY started from the same price. It is
 * undefined when there are fewer than 10 days, as the terminal app draws none. */
export function stockChart(stock: Pick<service.MarketStock, "symbol" | "days" | "benchmark">): StockChart | undefined {
  const all = stock.days ?? [];
  const days = all.slice(Math.max(0, all.length - 252));
  if (days.length < 10) return undefined;
  const byDate = new Map<string, number>();
  if (stock.symbol !== "SPY") for (const d of stock.benchmark ?? []) byDate.set(d.date, d.close);
  const base = byDate.get(days[0].date) ?? 0;
  const market: ChartPoint[] = [];
  for (const d of days) {
    const v = byDate.get(d.date) ?? 0;
    if (base > 0 && v > 0) market.push({ time: d.date, value: (v / base) * days[0].close });
  }
  const closes = days.map((d) => d.close);
  const low = Math.min(...closes, ...market.map((p) => p.value));
  const high = Math.max(...closes, ...market.map((p) => p.value));
  if (high <= low) return undefined;
  return {
    own: days.map((d) => ({ time: d.date, value: d.close })),
    market,
    tone: moveTone(percentMove(closes[0], closes[closes.length - 1])),
    caption: "One year of closes" + (market.length > 0 ? "; grey is SPY from the same start" : ""),
  };
}

export interface StockView {
  symbol: string;
  name: string;
  /** about is the exchange and whether the stock is tradable. */
  about: string;
  price: string;
  move: string;
  moveTone: Tone;
  /** delayedNote says the price is the late all-exchange one; undefined in regular hours. */
  delayedNote?: string;
  chart?: StockChart;
  facts: [string, string][];
  news: { when: string; text: string }[];
  events: { when: string; text: string }[];
  /** unavailable is one sentence for each part the service could not read. */
  unavailable: string[];
}

/** stockView turns the service's answer into the page's text. now is the
 * clock the times are written against. */
export function stockView(stock: service.MarketStock, now: Date = new Date()): StockView {
  const m = measureStock(stock);
  const move = percentMove(m.previousClose, m.price);
  const exchange = plainText(stock.asset.exchange);
  const at = (iso: string) => shortTime(new Date(iso), now);
  const delayed = stock.quote?.delayed === true;
  return {
    symbol: stock.symbol,
    name: plainText(stock.asset.name),
    about: `${exchange}, ${stock.asset.tradable ? "tradable" : "not tradable"}`,
    price: price(m.price),
    move: `${percent(move)} today`,
    moveTone: moveTone(move),
    delayedNote: delayed ? `Outside regular hours this is the last price of all exchanges, 15 minutes late (from ${at(stock.quote!.at)}).` : undefined,
    chart: stockChart(stock),
    facts: stockFacts(m, stock.quote, now),
    news: (stock.news ?? []).slice(0, 12).map((n: alpaca.StockNews) => ({ when: at(n.at), text: `${plainText(n.headline)} (${plainText(n.source)})` })),
    events: (stock.events ?? []).slice(0, 10).map((v: alpaca.StockEvent) => ({
      when: v.date,
      text: `${plainText(v.kind.replaceAll("_", " "))} ${plainText(v.detail ?? "")}`.trim(),
    })),
    unavailable: Object.keys(stock.unavailable ?? {})
      .sort()
      .map((part) => `The ${part} could not be read: ${plainText(stock.unavailable![part])}`),
  };
}

export const malformedSymbol = (symbol: string) =>
  `“${symbol}” is not a stock symbol. A symbol starts with a capital letter and has up to 20 capital letters, digits, dots or hyphens.`;

/** stockProblem says why a stock could not be shown. The service names two
 * cases by code: unknown_stock and market_view_not_configured. */
export function stockProblem(err: unknown, symbol: string): string {
  if (err instanceof ServiceError) {
    if (err.code === "unknown_stock") return `No stock has the symbol ${symbol}.`;
    if (err.code === "market_view_not_configured") {
      return "There are no prices: start the service with paper-account-credentials-file and paper-account-id.";
    }
    if (err.status === 422) return malformedSymbol(symbol);
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}
