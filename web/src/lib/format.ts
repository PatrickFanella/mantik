// Numbers and words as the terminal app writes them that money.ts lacks,
// copied from Go: price (internal/cli) and Until (internal/words).
import { fixed, known, plural } from "./money";

const group = (whole: string) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** price writes a price with thousands separators: 2 decimals, 4 under 1. */
export function price(v: number): string {
  if (!known(v)) return "—";
  const [whole, rest] = fixed(Math.abs(v), Math.abs(v) < 1 ? 4 : 2).split(".");
  return `${v < 0 ? "-" : ""}${group(whole)}.${rest}`;
}

/** until says how far away a time is, like words.Until; ms is the distance. */
export function until(ms: number): string {
  const hours = ms / 3_600_000;
  if (ms <= 0) return "now";
  if (hours < 1) return `in ${plural(Math.trunc(ms / 60_000) + 1, "minute")}`;
  if (hours < 48) return `in ${plural(Math.trunc(hours), "hour")}`;
  return `in ${plural(Math.trunc(hours / 24 + 0.5), "day")}`;
}
