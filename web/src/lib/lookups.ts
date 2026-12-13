// The stocks looked up in this browser tab. The terminal app keeps them in
// memory for one session (tuiEnv.lookups); the web app keeps them in the
// tab's sessionStorage, so a reload keeps them and a new tab starts empty.
// They are listed first in Stocks › Stocks. Opening a stock's page adds it, as
// the terminal app's openStock does.
import { useSyncExternalStore } from "react";

const key = "mantik.lookups";
const symbol = /^[A-Z][A-Z0-9.]{0,15}$/; // hostinfo.StockSymbol
const listeners = new Set<() => void>();

function stored(): string {
  try {
    return window.sessionStorage.getItem(key) ?? "[]";
  } catch {
    return "[]"; // storage can be refused
  }
}

function parse(raw: string): string[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? [...new Set(list.filter((s): s is string => typeof s === "string" && symbol.test(s)))] : [];
  } catch {
    return [];
  }
}

let memo = { raw: "[]", list: [] as string[] };

/** lookups are the stocks looked up in this tab, oldest first. The same array
 * comes back until the list changes. */
export function lookups(): string[] {
  const raw = stored();
  if (raw !== memo.raw) memo = { raw, list: parse(raw) };
  return memo.list;
}

/** lookUp adds a stock to the looked-up stocks. A symbol that is already
 * there, or is not a stock symbol, changes nothing. */
export function lookUp(s: string): void {
  if (!symbol.test(s) || lookups().includes(s)) return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify([...lookups(), s]));
  } catch {
    return;
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** useLookups is lookups() that re-renders when a stock is looked up. */
export function useLookups(): string[] {
  return useSyncExternalStore(subscribe, lookups);
}
