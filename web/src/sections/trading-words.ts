// Small helpers the Trading sections share, copied from the Go ones they are
// named after: words.Until and jsonPath in internal/cli/tui_json.go. Plain,
// Compact, Plural and wordTone are in @/lib/money, and timeCell in
// @/table/pane, with the other sections'.
import { plainText, plural } from "@/lib/money";
import { longTime } from "@/lib/time";
import type { Cell } from "@/table/pane";

const hourMs = 3_600_000;

/** until says how far away a time is, as words.Until does. */
export function until(ms: number): string {
  if (ms <= 0) return "now";
  if (ms < hourMs) return "in " + plural(Math.trunc(ms / 60_000) + 1, "minute");
  if (ms < 48 * hourMs) return "in " + plural(Math.trunc(ms / hourMs), "hour");
  return "in " + plural(Math.trunc(ms / (24 * hourMs) + 0.5), "day");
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

/** textCell is a cell of plain text. */
export const textCell = (s: string): Cell => ({ text: plainText(s) });

/** dateTime writes 2 Jan 2006 15:04, as a window's dates are shown. */
export function dateTime(iso: string): string {
  return longTime(new Date(iso)).slice(0, -3);
}
