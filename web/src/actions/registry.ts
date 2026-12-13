// The sections' keyed actions, by "tab/section", in the terminal app's order.
// The key handler, the palette and the touch menus all read them from here.
// web/src/sections.json lists the same keys (registry.test.ts checks), and
// TestWebSectionsManifest in internal/cli compares those with the terminal
// app's. An action is added here and its key in sections.json, and its
// "tab/section key" entry comes off webPending.
import type { Action } from "./types";

export const sectionActions: Record<string, Action[]> = {};

const none: Action[] = [];

export function actionsFor(tab: string | undefined, section: string | undefined): Action[] {
  return sectionActions[`${tab}/${section}`] ?? none;
}
