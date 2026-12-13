// Small helpers the Trading sections share, copied from the Go ones they are
// named after: internal/words (Plain, Compact, Plural, Until), wordTone and
// jsonPath in internal/cli/tui_json.go.
import { longTime, shortTime, unixSeconds } from "@/lib/time";
import type { Cell, Tone } from "@/table/pane";

// Go's unicode.IsSpace, which Plain turns into a plain space. Written as code
// points, so no invisible character sits in the source.
const spaces = new Set(
  [9, 10, 11, 12, 13, 32, 133, 160, 5760, 8232, 8233, 8239, 8287, 12288, ...Array.from({ length: 11 }, (_, i) => 8192 + i)].map((c) => String.fromCharCode(c)),
);
// What Plain drops: control and format characters, and U+FFFD.
const dropped = /[\p{Cc}\p{Cf}]/u;
const replacement = String.fromCharCode(65533);

/** plainText is words.Plain: no control characters, one space between words. */
export function plainText(s: string): string {
  let out = "";
  for (const ch of s) {
    if (spaces.has(ch)) out += " ";
    else if (!dropped.test(ch) && ch !== replacement) out += ch;
  }
  return out.split(" ").filter(Boolean).join(" ");
}

/** compact is words.Compact for a whole number: 1.2K, 3.4M. */
export function compact(v: number): string {
  for (const [size, name] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (Math.abs(v) >= size) return (v / size).toFixed(1) + name;
  }
  return v.toFixed(0);
}

/** plural counts things: "1 problem", "2 problems". */
export function plural(n: number, name: string): string {
  return `${compact(n)} ${name}${n === 1 ? "" : "s"}`;
}

const hourMs = 3_600_000;

/** until says how far away a time is, as words.Until does. */
export function until(ms: number): string {
  if (ms <= 0) return "now";
  if (ms < hourMs) return "in " + plural(Math.trunc(ms / 60_000) + 1, "minute");
  if (ms < 48 * hourMs) return "in " + plural(Math.trunc(ms / hourMs), "hour");
  return "in " + plural(Math.trunc(ms / (24 * hourMs) + 0.5), "day");
}

/** wordTone colours a few words that mean the same in every record. */
export function wordTone(s: string): Tone {
  switch (s.toLowerCase()) {
    case "ready":
    case "resolved":
    case "completed":
    case "passed":
    case "pass":
    case "admitted":
    case "active":
    case "current":
    case "filled":
    case "accepted":
      return "good";
    case "failed":
    case "failure":
    case "error":
    case "rejected":
    case "unavailable":
    case "halted":
    case "blocked":
      return "bad";
    case "open":
    case "degraded":
    case "missed":
    case "warning":
    case "expired":
    case "pending":
      return "warn";
    case "—":
    case "none":
    case "not_configured":
      return "dim";
  }
  return "none";
}

/** jsonPath reads a value such as "command.policy.id": a field name, or a
 * list position. A path that leads nowhere is undefined. */
export function jsonPath(v: unknown, path: string): unknown {
  if (path === "") return v;
  for (const part of path.split(".")) {
    if (Array.isArray(v)) {
      const i = /^\d+$/.test(part) ? Number(part) : -1;
      v = i >= 0 && i < v.length ? v[i] : undefined;
    } else if (v !== null && typeof v === "object" && Object.hasOwn(v, part)) {
      v = (v as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return v;
}

/** timeCell is a time in grey that sorts by time, as Go's timeCell. */
export function timeCell(iso: string, now: Date): Cell {
  return { text: shortTime(new Date(iso), now), tone: "dim", num: unixSeconds(iso) };
}

/** textCell is a cell of plain text. */
export const textCell = (s: string): Cell => ({ text: plainText(s) });

/** dateTime writes 2 Jan 2006 15:04, as a window's dates are shown. */
export function dateTime(iso: string): string {
  return longTime(new Date(iso)).slice(0, -3);
}
