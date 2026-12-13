// Stocks › Stocks, copied from stockOrder and stocksPane in
// internal/cli/tui_stocks.go: the stocks that are looked up, held, watched or
// in the daily-price universe, then SPY and QQQ, each with its live quote and
// what its closes show. TestWebStocksFixture writes Go's order and rows for
// testdata/stocks-input.json to testdata/stocks-rows.json, and stocks.test.ts
// expects the same here.
import type { alpaca } from "@/api/types.gen";
import { ServiceError } from "@/lib/api";
import { decimal, moveTone } from "@/lib/money";
import { stockLink } from "@/lib/stock";
import { compact, fixed, known, lastAverage, lastRSI, percent, percentMove, plainText, price, spanMove } from "@/stock/measures";
import type { Cell, Pane, Row } from "@/table/pane";

/** stockSymbol is hostinfo.StockSymbol: a symbol the stock page can open. */
export const stockSymbol = /^[A-Z][A-Z0-9.]{0,15}$/;

/** StocksRead is what the section reads: the paper account's positions, the
 * watchlist, the daily-price universe, the stocks looked up in this browser
 * session and the quotes and closes for the stocks stockOrder lists. */
export interface StocksRead {
  held: alpaca.PaperHolding[];
  watched: string[];
  universe: string[];
  lookups: string[];
  quotes: alpaca.StockQuote[];
  closes: Record<string, number[]>;
  /** problem is why prices are missing, in words; see marketProblem. */
  problem?: string;
}

/** uniqueSymbols keeps the valid symbols, each at its first place. */
function uniqueSymbols(list: string[]): string[] {
  const seen = new Set<string>();
  for (const s of list) if (stockSymbol.test(s)) seen.add(s);
  return [...seen];
}

/** stockOrder lists the stocks the section shows: looked up, held (by
 * symbol), watched, in the daily-price universe, then SPY and QQQ. */
export function stockOrder(held: alpaca.PaperHolding[], watched: string[], universe: string[], lookups: string[]): string[] {
  const heldSymbols = [...new Set(held.map((p) => p.symbol))].sort(); // sortedKeys: byte order
  return uniqueSymbols([...lookups, ...heldSymbols, ...watched, ...universe, "SPY", "QQQ"]);
}

/** marketProblem explains missing prices. */
export function marketProblem(err: unknown): string {
  if (err instanceof ServiceError && err.code === "market_view_not_configured") {
    return "There are no prices: start the service with paper-account-credentials-file and paper-account-id.";
  }
  return "Prices are missing. " + plainText(err instanceof Error ? err.message : String(err));
}

const sparks = "▁▂▃▄▅▆▇█";

/** sparkline draws values as one line of at most width characters. */
export function sparkline(values: number[], width: number): string {
  if (values.length < 2) return "";
  const low = Math.min(...values);
  const high = Math.max(...values);
  const n = Math.min(width, values.length);
  let out = "";
  for (let i = 0; i < n; i++) {
    const v = values[Math.floor((i * (values.length - 1)) / Math.max(1, n - 1))];
    const step = high > low ? Math.trunc(((v - low) / (high - low)) * 7.99) : 3;
    out += sparks[Math.max(0, Math.min(7, step))];
  }
  return out;
}

function moveCell(v: number): Cell {
  return { text: percent(v), tone: moveTone(v), ...(known(v) ? { num: v } : {}) };
}

function numCell(text: string, v: number): Cell {
  return { text, ...(known(v) ? { num: v } : {}) };
}

/** trendCell draws three months of closes, sorted by how far they moved. */
function trendCell(closes: number[]): Cell {
  const recent = closes.slice(Math.max(0, closes.length - 63));
  return { ...moveCell(spanMove(recent, recent.length - 1)), text: sparkline(recent, 14) };
}

/** stocksPane lists the stocks. A row is a link to the stock's page, and
 * carries its symbol for the stock actions. */
export function stocksPane(read: StocksRead): Pane {
  const held = new Map(read.held.map((p) => [p.symbol, p]));
  const quotes = new Map(read.quotes.map((q) => [q.symbol, q]));
  const watched = new Set(read.watched);
  const symbols = stockOrder(read.held, read.watched, read.universe, read.lookups);
  const rows: Row[] = symbols.map((s) => {
    const q = quotes.get(s);
    const closes = read.closes[s] ?? [];
    let last = closes.length > 0 ? closes[closes.length - 1] : NaN;
    let today = NaN;
    if (q) {
      last = q.price;
      today = percentMove(q.previous_close ?? 0, q.price);
    }
    const rsi = lastRSI(closes);
    const p = held.get(s);
    const worth = p ? decimal(p.market_value) : NaN;
    return {
      key: s,
      cells: [
        { text: s + (watched.has(s) ? "*" : "") },
        numCell(price(last), last),
        moveCell(today),
        trendCell(closes),
        p ? numCell("$" + compact(worth), worth) : { text: "" },
        moveCell(spanMove(closes, 5)),
        moveCell(spanMove(closes, 21)),
        moveCell(spanMove(closes, 252)),
        numCell(known(rsi) ? fixed(rsi, 0) : "—", rsi),
        moveCell(percentMove(lastAverage(closes, 200), last)),
      ],
      detail: { title: s, parts: [], stock: s },
      link: stockLink(s),
    };
  });
  return {
    columns: [
      { id: "stock", title: "Stock", width: 7 },
      { id: "price", title: "Price", width: 10, right: true },
      { id: "move", title: "Move", width: 8, right: true },
      { id: "trend", title: "3 months", width: 14, optional: true },
      { id: "held", title: "Held", width: 8, right: true, optional: true },
      { id: "week", title: "1 week", width: 8, right: true, optional: true },
      { id: "month", title: "1 month", width: 8, right: true, optional: true },
      { id: "year", title: "1 year", width: 8, right: true, optional: true },
      { id: "rsi", title: "RSI", width: 4, right: true, optional: true },
      { id: "vs200", title: "vs 200d", width: 8, right: true, optional: true },
    ],
    rows,
    empty: "No stocks yet. Press g to look one up.",
    headLines: read.problem ? [[{ text: read.problem, tone: "warn" }]] : undefined,
  };
}
