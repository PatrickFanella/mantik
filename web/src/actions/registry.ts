// The sections' keyed actions, by "tab/section", in the terminal app's order.
// The key handler, the palette and the touch menus all read them from here.
// web/src/sections.json lists the same keys (registry.test.ts checks), and
// TestWebSectionsManifest in internal/cli compares those with the terminal
// app's. An action is added here and its key in sections.json, and its
// "tab/section key" entry comes off webPending.
import { findSection } from "@/layout/tabs";
import { stockActions } from "./stock";
import type { Action } from "./types";

export const sectionActions: Record<string, Action[]> = {
  "stocks/stocks": stockActions,
  "portfolio/account": stockActions,
  "portfolio/orders": stockActions,
  "system/data": stockActions,
};

const none: Action[] = [];

/** actionsFor lists the open page's actions. A stock's page, /stocks/<SYMBOL>,
 * is no section, but has the stock actions. */
export function actionsFor(tab: string | undefined, section: string | undefined): Action[] {
  if (tab === "stocks" && section && !findSection(tab, section)) return stockActions;
  return sectionActions[`${tab}/${section}`] ?? none;
}
