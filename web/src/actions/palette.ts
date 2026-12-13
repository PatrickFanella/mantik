// What the palette (:) offers and how it matches what is typed, as newPalette
// and matches in internal/cli/tui_overlay.go do.
import { findSection, tabs, type SectionInfo, type TabInfo } from "@/layout/tabs";
import { actionsFor, startActions } from "./registry";
import type { Action } from "./types";

interface Choice {
  /** id is unique among the choices. */
  id: string;
  title: string;
  /** hint is said beside the title and matched after it. */
  hint: string;
  tab: string;
  section: string;
}

export type PaletteChoice =
  | (Choice & { kind: "go" })
  | (Choice & { kind: "action"; action: Action; here: boolean })
  // Go to a stock asks for its symbol, as g does.
  | { kind: "stock"; id: string; title: string; hint: string };

/** sectionTitle is how the terminal app's palette names a section: the tab
 * alone when it has one section. */
export function sectionTitle(t: TabInfo, s: SectionInfo): string {
  return t.sections.length > 1 ? `${t.title} › ${s.title}` : t.title;
}

/** actionTitle is an action's label as a title: "Stop this run". */
export const actionTitle = (a: Action) => a.label.charAt(0).toUpperCase() + a.label.slice(1);

/** paletteChoices lists, in order: the open section's actions, the runs to
 * start, every other section's actions, every tab and section, built or not,
 * and Go to a stock. */
export function paletteChoices(tab?: string, section?: string): PaletteChoice[] {
  const here: PaletteChoice[] = [];
  const elsewhere: PaletteChoice[] = [];
  const places: PaletteChoice[] = [];
  // A stock's page is no section, but has actions of its own.
  if (tab && section && !findSection(tab, section)) {
    for (const a of actionsFor(tab, section)) {
      here.push({ kind: "action", id: `do ${tab}/${section} ${a.key}`, title: actionTitle(a), hint: "this page", tab, section, action: a, here: true });
    }
  }
  for (const t of tabs) {
    for (const s of t.sections) {
      const open = t.id === tab && s.id === section;
      for (const a of actionsFor(t.id, s.id)) {
        (open ? here : elsewhere).push({
          kind: "action",
          id: `do ${t.id}/${s.id} ${a.key}`,
          title: actionTitle(a),
          hint: open ? "this page" : sectionTitle(t, s),
          tab: t.id,
          section: s.id,
          action: a,
          here: open,
        });
      }
      places.push({ kind: "go", id: `go ${t.id}/${s.id}`, title: sectionTitle(t, s), hint: "go to", tab: t.id, section: s.id });
    }
  }
  places.push({ kind: "stock", id: "ask stock", title: "Go to a stock", hint: "look up" });
  // The terminal app's palette lists each run to start after this page's
  // actions. They run where the app is, so they never leave the page.
  const starts: PaletteChoice[] = startActions.map((a) => ({ kind: "action", id: `start ${a.label}`, title: actionTitle(a), hint: "start", tab: "runs", section: "start", action: a, here: true }));
  return [...here, ...starts, ...elsewhere, ...places];
}

/** matchChoices keeps the choices that have every typed word in their title
 * or hint, ignoring case: titles that start with what was typed first, then
 * the other titles with every word, then those that need the hint. */
export function matchChoices<T extends { title: string; hint: string }>(choices: T[], typed: string): T[] {
  const query = typed.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const hasAll = (text: string) => words.every((w) => text.includes(w));
  const first: T[] = [];
  const rest: T[] = [];
  const hinted: T[] = [];
  for (const c of choices) {
    const title = c.title.toLowerCase();
    if (query !== "" && title.startsWith(query)) first.push(c);
    else if (hasAll(title)) rest.push(c);
    else if (hasAll(`${title} ${c.hint.toLowerCase()}`)) hinted.push(c);
  }
  return [...first, ...rest, ...hinted];
}
