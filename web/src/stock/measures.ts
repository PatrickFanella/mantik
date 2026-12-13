// A stock's numbers, copied from internal/cli/stock_measures.go: measureStock
// and stockFacts. TestWebStockFixture writes Go's facts for fixtures to
// testdata/facts.json, and measures.test.ts expects the same here. An
// unavailable measure is NaN, as in Go.
import type { alpaca } from "@/api/types.gen";
import { shortTime } from "@/lib/time";

export const known = (v: number) => Number.isFinite(v);

/** fixed is Go's %.<d>f: the exact decimal value rounded, a tie to even. */
export function fixed(v: number, d: number): string {
  const plain = v.toFixed(d);
  const exact = Math.abs(v).toFixed(d + 30);
  const cut = exact.length - 30;
  if (/^50*$/.test(exact.slice(cut))) {
    const kept = exact.slice(0, cut).replace(/\.$/, "");
    if (Number(kept.replace(".", "").slice(-1)) % 2 === 0) return (v < 0 ? "-" : "") + kept;
  }
  return plain;
}

/** price is Go's price: two decimals, four below 1, thousands separated. */
export function price(v: number): string {
  if (!known(v)) return "—";
  const text = fixed(Math.abs(v), Math.abs(v) < 1 ? 4 : 2);
  const [whole, rest] = text.split(".");
  return (v < 0 ? "-" : "") + whole.replace(/\B(?=(\d{3})+$)/g, ",") + "." + rest;
}

/** percent is Go's percent: a sign and two decimals. */
export function percent(v: number): string {
  if (!known(v)) return "—";
  if (Math.abs(v) < 0.005) v = 0;
  return `${v < 0 ? "-" : "+"}${fixed(Math.abs(v), 2)}%`;
}

/** compact is words.Compact: 1.2K, 3.4M. */
export function compact(v: number): string {
  if (!known(v)) return "—";
  for (const [size, name] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (Math.abs(v) >= size) return fixed(v / size, 1) + name;
  }
  return fixed(v, 0);
}

/** plainText is words.Plain: outside text with line breaks as spaces and
 * control or invisible characters dropped. */
export function plainText(s: string): string {
  return s
    .replace(/[\p{Z}\t\n\v\f\r\u0085]/gu, " ")
    .replace(/[\p{Cc}\p{Cf}�]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

export function percentMove(from: number, to: number): number {
  return from <= 0 || to <= 0 ? NaN : (to / from - 1) * 100;
}

/** spanMove is the percent move over the last n trading days. */
export function spanMove(closes: number[], n: number): number {
  return n < 1 || closes.length <= n ? NaN : percentMove(closes[closes.length - 1 - n], closes[closes.length - 1]);
}

const mean = (values: number[]) => (values.length === 0 ? NaN : values.reduce((a, b) => a + b, 0) / values.length);
export const lastAverage = (values: number[], n: number) => (values.length < n ? NaN : mean(values.slice(values.length - n)));

/** lastRSI is the 14-day RSI at the last close, as the Go TA-Lib port
 * (ta-lib.github.io/go) computes it, in the same order of arithmetic: a flat
 * series reads 50, not 0. */
export function lastRSI(closes: number[]): number {
  const period = 14;
  if (closes.length <= period) return NaN;
  const inv = 1 / period;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    const up = d > 0 ? d : 0;
    gain += up;
    loss += up - d;
  }
  loss *= inv;
  gain *= inv;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const up = d > 0 ? d : 0;
    loss *= period - 1;
    gain *= period - 1;
    gain += up;
    loss += up - d;
    loss *= inv;
    gain *= inv;
  }
  const sum = gain + loss;
  return sum >= 2.2250738585072014e-308 ? 100 * (gain / sum) : 50; // DBL_MIN
}

/** lastATR is TA-Lib's 14-day average true range at the last bar. */
function lastATR(days: alpaca.StockDay[]): number {
  const period = 14;
  const range = (i: number) => Math.max(days[i].high - days[i].low, Math.abs(days[i - 1].close - days[i].high), Math.abs(days[i - 1].close - days[i].low));
  let atr = 0;
  for (let i = 1; i <= period; i++) atr += range(i);
  atr /= period;
  for (let i = period + 1; i < days.length; i++) atr = (atr * (period - 1) + range(i)) / period;
  return atr;
}

export const measureSpans = [
  { name: "1 week", days: 5 },
  { name: "1 month", days: 21 },
  { name: "3 months", days: 63 },
  { name: "6 months", days: 126 },
  { name: "1 year", days: 252 },
];

export interface Measures {
  price: number;
  previousClose: number;
  high52: number;
  low52: number;
  rsi14: number;
  sma50: number;
  sma200: number;
  atrPercent: number;
  volatility: number;
  beta: number;
  drawdown: number;
  dollarVolume: number;
  returns: number[];
  benchmarkMoves: number[];
}

export interface StockParts {
  days: alpaca.StockDay[] | null;
  benchmark: alpaca.StockDay[] | null;
  quote?: alpaca.StockQuote;
}

/** measureStock describes one stock's recent trading for a reader. */
export function measureStock(s: StockParts): Measures {
  const days = s.days ?? [];
  const n = days.length;
  const closes = days.map((d) => d.close);
  const m: Measures = {
    price: NaN, previousClose: NaN, high52: NaN, low52: NaN, rsi14: NaN, sma50: NaN, sma200: NaN,
    atrPercent: NaN, volatility: NaN, beta: NaN, drawdown: NaN, dollarVolume: NaN, returns: [], benchmarkMoves: [],
  };
  if (n > 0) m.price = closes[n - 1];
  if (n > 1) m.previousClose = closes[n - 2];
  if (s.quote) {
    m.price = s.quote.price;
    if ((s.quote.previous_close ?? 0) > 0) m.previousClose = s.quote.previous_close!;
  }
  const year = Math.min(n, 252);
  if (year > 0) {
    m.high52 = days[n - year].high;
    m.low52 = days[n - year].low;
    let peak = 0;
    m.drawdown = 0;
    for (let i = n - year; i < n; i++) {
      m.high52 = Math.max(m.high52, days[i].high);
      m.low52 = Math.min(m.low52, days[i].low);
      peak = Math.max(peak, closes[i]);
      m.drawdown = Math.min(m.drawdown, percentMove(peak, closes[i])); // like Go's min, NaN wins
    }
  }
  m.rsi14 = lastRSI(closes);
  m.sma50 = lastAverage(closes, 50);
  m.sma200 = lastAverage(closes, 200);
  m.dollarVolume = lastAverage(days.map((d) => d.close * d.volume), 20);
  if (n > 14) m.atrPercent = (lastATR(days) / closes[n - 1]) * 100;

  const benchmark = s.benchmark ?? [];
  const benchmarkCloses = benchmark.map((d) => d.close);
  const byDate = new Map(benchmark.map((d) => [d.date, d.close]));
  for (const span of measureSpans) {
    m.returns.push(spanMove(closes, span.days));
    m.benchmarkMoves.push(spanMove(benchmarkCloses, span.days));
  }
  const own: number[] = [];
  const market: number[] = [];
  for (let i = Math.max(1, n - 252); i < n; i++) {
    const a = byDate.get(days[i - 1].date) ?? 0;
    const b = byDate.get(days[i].date) ?? 0;
    if (a > 0 && b > 0 && closes[i - 1] > 0) {
      own.push(closes[i] / closes[i - 1] - 1);
      market.push(b / a - 1);
    }
  }
  if (own.length >= 60) {
    const x = mean(market);
    const y = mean(own);
    let covariance = 0;
    let variance = 0;
    for (let i = 0; i < own.length; i++) {
      covariance += (market[i] - x) * (own[i] - y);
      variance += (market[i] - x) * (market[i] - x);
    }
    if (variance > 0) m.beta = covariance / variance;
  }
  if (n > 20) {
    const moves: number[] = [];
    for (let i = n - 20; i < n; i++) moves.push(closes[i] / closes[i - 1] - 1);
    const average = mean(moves);
    let squares = 0;
    for (const v of moves) squares += (v - average) * (v - average);
    m.volatility = Math.sqrt((squares / (moves.length - 1)) * 252) * 100;
  }
  return m;
}

/** stockFacts writes the measures as labelled lines. now is the clock the
 * "Price from" time is written against. */
export function stockFacts(m: Measures, q: alpaca.StockQuote | undefined, now: Date = new Date()): [string, string][] {
  const facts: [string, string][] = [["Price", `${price(m.price)} (${percent(percentMove(m.previousClose, m.price))} since the last close)`]];
  if (q && (q.low ?? 0) > 0) {
    facts.push(["Last session", `${price(q.low!)} to ${price(q.high ?? 0)}${q.delayed ? "" : " on IEX"}`]);
  }
  if (q?.delayed) facts.push(["Price from", `${shortTime(new Date(q.at), now)}, 15 minutes late`]);
  if (known(m.low52)) {
    const place = m.high52 > m.low52 ? ` (${fixed(((m.price - m.low52) / (m.high52 - m.low52)) * 100, 0)}% of the way up)` : "";
    facts.push(["52-week range", `${price(m.low52)} to ${price(m.high52)}${place}`]);
  }
  measureSpans.forEach((span, i) => {
    if (i < m.returns.length && known(m.returns[i])) {
      let text = percent(m.returns[i]);
      if (known(m.benchmarkMoves[i])) text += ` (SPY ${percent(m.benchmarkMoves[i])})`;
      facts.push([span.name, text]);
    }
  });
  const more: [string, number, string][] = [
    ["50-day average", m.sma50, `${price(m.sma50)} (price is ${percent(percentMove(m.sma50, m.price))} from it)`],
    ["200-day average", m.sma200, `${price(m.sma200)} (price is ${percent(percentMove(m.sma200, m.price))} from it)`],
    ["RSI (14 days)", m.rsi14, fixed(m.rsi14, 0)],
    ["Typical day's range", m.atrPercent, `${fixed(m.atrPercent, 1)}%`],
    ["Volatility (yearly)", m.volatility, `${fixed(m.volatility, 0)}%`],
    ["Moves with SPY", m.beta, `${fixed(m.beta, 2)} times (beta)`],
    ["Worst fall, 1 year", m.drawdown, percent(m.drawdown)],
    ["Traded per day", m.dollarVolume, `$${compact(m.dollarVolume)}`],
  ];
  for (const [label, value, text] of more) if (known(value)) facts.push([label, text]);
  return facts;
}
