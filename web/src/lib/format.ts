// Numbers and words as the terminal app writes them, copied from Go:
// price, percent, usd, compact and plural (internal/cli), and Plain and Until
// (internal/words). Go rounds a tie to the even digit (strconv) or away from
// zero (big.Rat); JavaScript's toFixed rounds a tie up, so fixed() fixes that.

/** fixed is strconv.FormatFloat(v, 'f', digits, 64): the exact value of v,
 * rounded half to even. */
export function fixed(v: number, digits: number): string {
  const text = Math.abs(v).toFixed(digits); // rounds a tie up
  const exact = Math.abs(v).toFixed(Math.min(digits + 25, 100));
  const tail = exact.slice(exact.length - 25);
  let out = text;
  if (tail === `5${"0".repeat(24)}`) {
    const down = exact.slice(0, exact.length - 25).replace(/\.$/, "");
    if (Number(down[down.length - 1]) % 2 === 0) out = down;
  }
  return (v < 0 ? "-" : "") + out;
}

/** known is false for NaN and infinity, which the terminal app writes as —. */
export const known = (v: number) => Number.isFinite(v);

const group = (whole: string) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** price writes a price with thousands separators: 2 decimals, 4 under 1. */
export function price(v: number): string {
  if (!known(v)) return "—";
  const [whole, rest] = fixed(Math.abs(v), Math.abs(v) < 1 ? 4 : 2).split(".");
  return `${v < 0 ? "-" : ""}${group(whole)}.${rest}`;
}

/** percent writes a signed percentage: +0.50%. */
export function percent(v: number): string {
  if (!known(v)) return "—";
  if (Math.abs(v) < 0.005) v = 0;
  return `${v < 0 ? "" : "+"}${fixed(v, 2)}%`;
}

/** compact shortens a number: 1.2K, 3.4M. */
export function compact(v: number): string {
  if (!known(v)) return "—";
  for (const [size, name] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (Math.abs(v) >= size) return fixed(v / size, 1) + name;
  }
  return fixed(v, 0);
}

/** plural counts things: "1 problem", "2 problems". */
export function plural(n: number, name: string): string {
  return `${compact(n)} ${name}${n === 1 ? "" : "s"}`;
}

// decimalText is what Go's big.Rat.SetString reads, without fractions and hex.
const decimalText = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

/** usd writes a decimal string as dollars and cents, rounded half away from
 * zero; "-" is a value that is not a decimal. */
export function usd(text: string): string {
  const m = decimalText.exec(text);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) return "-";
  const [, sign, whole, frac = "", exp = "0"] = m;
  // value = digits / 10^scale
  let digits = BigInt(whole + frac);
  let scale = frac.length - Number(exp);
  if (scale < 2) {
    digits *= 10n ** BigInt(2 - scale);
    scale = 2;
  }
  const div = 10n ** BigInt(scale - 2);
  let cents = digits / div;
  if ((digits % div) * 2n >= div) cents += 1n;
  const negative = sign === "-" && digits !== 0n;
  const s = cents.toString().padStart(3, "0");
  return `${negative ? "-" : ""}$${group(s.slice(0, -2))}.${s.slice(-2)}`;
}

/** decimal reads a decimal string for display; NaN is not reported. */
export function decimal(text: string): number {
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN;
}

/** percentMove is the percent change from one price to another. */
export function percentMove(from: number, to: number): number {
  return from <= 0 || to <= 0 || Number.isNaN(from) || Number.isNaN(to) ? NaN : (to / from - 1) * 100;
}

/** signedDollars writes a gain or a loss: +$12.50. */
export function signedDollars(v: number): string {
  if (!known(v)) return "—";
  const text = usd(fixed(v, 2));
  return v >= 0 ? `+${text}` : text;
}

/** trimDecimal drops the zeros a stored decimal ends with. */
export function trimDecimal(s: string): string {
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return plain(s);
}

/** plain makes outside text safe to show: white space becomes one space and
 * control and invisible characters go, as words.Plain does. */
export function plain(s: string): string {
  return s
    .replace(/\s/gu, " ")
    .replace(/[\p{Cc}\p{Cf}�]/gu, "")
    .split(" ")
    .filter(Boolean)
    .join(" ");
}

/** until says how far away a time is, like words.Until; ms is the distance. */
export function until(ms: number): string {
  const hours = ms / 3_600_000;
  if (ms <= 0) return "now";
  if (hours < 1) return `in ${plural(Math.trunc(ms / 60_000) + 1, "minute")}`;
  if (hours < 48) return `in ${plural(Math.trunc(hours), "hour")}`;
  return `in ${plural(Math.trunc(hours / 24 + 0.5), "day")}`;
}
