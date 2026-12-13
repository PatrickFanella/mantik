// Words and numbers as the terminal app writes them (internal/words and
// trimDecimal in internal/cli/tui_home.go).

/** plain is Go's words.Plain: whitespace becomes one space, control and
 * format characters go. */
export function plain(s: string): string {
  return s
    .replace(/\s/gu, " ")
    .replace(/[\p{Cc}\p{Cf}\uFFFD]/gu, "")
    .split(" ")
    .filter(Boolean)
    .join(" ");
}

/** compact shortens a number: 1.2K, 3.4M. Go rounds a tie to even
 * (1250 is 1.2K); toFixed would round it up. */
export function compact(v: number): string {
  if (!Number.isFinite(v)) return "—";
  for (const [size, name] of [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ] as const) {
    if (Math.abs(v) >= size) {
      const x = Math.abs(v / size);
      let text = x.toFixed(1); // toFixed, like Go, rounds the exact value
      if (Number.isInteger(x * 4) && (x * 4) % 2 === 1) {
        const n = Math.floor(x * 10); // an exact tie goes to the even tenth
        text = ((n % 2 === 0 ? n : n + 1) / 10).toFixed(1);
      }
      return `${v < 0 ? "-" : ""}${text}${name}`;
    }
  }
  return v.toFixed(0);
}

/** plural counts things: "1 day", "2 days". */
export function plural(n: number, name: string): string {
  return `${compact(n)} ${name}${n === 1 ? "" : "s"}`;
}

/** trimDecimal drops the zeros a stored decimal ends with. */
export function trimDecimal(s: string): string {
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.+$/, "");
  return plain(s);
}
