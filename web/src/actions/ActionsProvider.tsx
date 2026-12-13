// The key handler, the palette, the keys box and the confirmation dialog, for
// the whole app. Sections read their actions and run them through
// useActions().
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { tabs } from "@/layout/tabs";
import { toneClass } from "@/table/DataTable";
import type { Row, Tone } from "@/table/pane";
import { cn } from "@/lib/utils";
import type { JobRequest } from "@/jobs/api";
import type { TableView } from "@/layout/search";
import { startJob, type StartOptions } from "@/jobs/start";
import { AskDialog, ConfirmDialog, FormDialog, KeysDialog, StockDialog } from "./Dialogs";
import { focusFilter, isControl, isTextField, keyName, layerOpen } from "./keys";
import { askBluesky } from "./bluesky";
import { Palette } from "./Palette";
import type { PaletteChoice } from "./palette";
import { askInvestigate } from "./investigate";
import { actionsFor } from "./registry";
import type { Action, ActionContext, Ask, Confirmation, Destination, Form } from "./types";

interface ActionsValue {
  /** actions are the open section's, from the registry. */
  actions: Action[];
  /** perform runs an action on row: after the dialog when it asks for one. */
  perform: (action: Action, row?: Row) => void;
  /** select names the row that keys and the palette act on: the row under
   * the cursor, else the opened row. */
  select: (row?: Row) => void;
  /** setKeys gives the handler the open section's movement keys. */
  setKeys: (keys?: SectionKeys) => void;
  /** say writes the line at the foot of the page. */
  say: (text: string, tone?: Tone) => void;
  openPalette: () => void;
  notice?: { text: string; tone: Tone };
}

/** SectionKeys handles a key the app's own keys left, such as j or s, and
 * reports whether it did anything with it. */
export type SectionKeys = (name: string) => boolean;

const ActionsContext = createContext<ActionsValue>({ actions: [], perform: () => {}, select: () => {}, setKeys: () => {}, say: () => {}, openPalette: () => {} });

export function useActions() {
  return useContext(ActionsContext);
}

type Layer =
  | { kind: "palette" }
  | { kind: "keys" }
  | { kind: "stock" }
  | { kind: "ask"; form: Ask }
  | { kind: "confirm"; confirmation: Confirmation; onYes: () => void; onNo: () => void }
  | { kind: "form"; form: Form };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ActionsProvider({ children }: { children: ReactNode }) {
  const { tab, section } = useParams({ strict: false }) as { tab?: string; section?: string };
  const view = useSearch({ strict: false }) as TableView;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const actions = actionsFor(tab, section);
  const [selected, select] = useState<Row>();
  const [layer, setLayer] = useState<Layer>();
  const [notice, setNotice] = useState<{ text: string; tone: Tone }>();
  const close = useCallback(() => setLayer(undefined), []);
  const sectionKeys = useRef<SectionKeys>(undefined);
  const performer = useRef<ActionsValue["perform"]>(undefined);
  const setKeys = useCallback((keys?: SectionKeys) => {
    sectionKeys.current = keys;
  }, []);

  // The terminal app clears its status line after 12 seconds.
  const say = useCallback((text: string, tone: Tone = "none") => setNotice({ text, tone }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), 12_000);
    return () => clearTimeout(t);
  }, [notice]);

  // What every action gets besides its row: the foot line, pages, boxes,
  // forms, runs and a reload.
  const tools = useMemo(() => {
    const openPage = (to: Destination) => void navigate({ to: "/$tab/$section", params: { tab: to.tab, section: to.section }, search: to.search });
    const ask = (form: Ask) => setLayer({ kind: "ask", form });
    const form = (form: Form) => setLayer({ kind: "form", form });
    const confirm = (confirmation: Confirmation) =>
      new Promise<boolean>((resolve) => setLayer({ kind: "confirm", confirmation, onYes: () => resolve(true), onNo: () => resolve(false) }));
    const open = (id: number) => openPage({ tab: "runs", section: "jobs", search: { row: String(id) } });
    // The path is in the URL, so Back returns to the section that opened it.
    const openRecords = (path: string) => openPage({ tab: "records", section: "list", search: { path } });
    return {
      say,
      go: openPage,
      ask,
      form,
      openRecords,
      // Every read the open page has is read again.
      reload: () => void queryClient.invalidateQueries(),
      startJob: (request: JobRequest, options: StartOptions = {}) => startJob(request, options, { say, confirm, open, queryClient }),
      perform: (action: Action) => performer.current?.(action),
    };
  }, [navigate, queryClient, say]);
  const context = useCallback((row?: Row): ActionContext => ({ row, view, ...tools }), [tools, view]);

  const run = useCallback(
    (action: Action, row?: Row) => {
      try {
        const done = action.run(context(row));
        if (done instanceof Promise) done.catch((e: unknown) => say(message(e), "bad"));
      } catch (e) {
        say(message(e), "bad");
      }
    },
    [context, say],
  );

  const perform = useCallback(
    (action: Action, row?: Row) => {
      if (action.needsRow && !row) {
        say("Open a row first.", "warn");
        return;
      }
      if (!action.confirm) {
        run(action, row);
        return;
      }
      try {
        const confirmation = action.confirm(context(row));
        if (confirmation) setLayer({ kind: "confirm", confirmation, onYes: () => run(action, row), onNo: () => {} });
      } catch (e) {
        say(message(e), "bad");
      }
    },
    [context, run, say],
  );

  useEffect(() => {
    performer.current = perform;
  }, [perform]);

  const pick = (c: PaletteChoice) => {
    setLayer(undefined);
    if (c.kind === "stock") {
      setLayer({ kind: "stock" });
      return;
    }
    if (c.kind === "action" && c.here) {
      perform(c.action, selected);
      return;
    }
    void navigate({ to: "/$tab/$section", params: { tab: c.tab, section: c.section } });
    if (c.kind === "action") perform(c.action); // another section's row is not open yet
  };

  const go = (tabId: string, sectionId: string) => void navigate({ to: "/$tab/$section", params: { tab: tabId, section: sectionId } });

  // One handler, in the terminal app's order: an open dialog or menu first,
  // then a focused text field, then the section's actions, then the app's
  // own keys, then the section's movement keys. It listens while capturing,
  // so a section's key wins over what the focused row would do with it.
  // Tab and Shift+Tab are left to the browser.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (layer || layerOpen(e.target) || isTextField(e.target)) return;
    const name = keyName(e);
    if (!name) return;
    if ((name === "enter" || name === " ") && isControl(e.target)) return;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const action = actions.find((a) => a.key === name);
    if (action) {
      handled();
      perform(action, selected);
      return;
    }
    switch (name) {
      case ":":
      case "ctrl+k":
      case "ctrl+p":
        handled();
        setLayer({ kind: "palette" });
        return;
      case "?":
        handled();
        setLayer({ kind: "keys" });
        return;
      case "/":
        if (focusFilter()) handled();
        return;
      case "g":
        handled();
        setLayer({ kind: "stock" });
        return;
      case "i":
        // Where a section has no `i` of its own, as in the terminal app.
        handled();
        askInvestigate(context());
        return;
      case "b":
        handled();
        askBluesky(context());
        return;
      case "right":
      case "l":
      case "]":
      case "left":
      case "h":
      case "[": {
        // The open tab's next or previous section, wrapping round. A page
        // that is no section, such as a stock's, steps from the tab's ends.
        const t = tabs.find((x) => x.id === tab);
        if (!t || t.sections.length < 2) return;
        const n = t.sections.length;
        const at = t.sections.findIndex((s) => s.id === section);
        const back = name === "left" || name === "h" || name === "[";
        handled();
        go(t.id, t.sections[back ? (at < 0 ? n - 1 : (at + n - 1) % n) : (at + 1) % n].id);
        return;
      }
    }
    const n = /^[1-9]$/.test(name) ? Number(name) : 0;
    if (n >= 1 && n <= tabs.length) {
      handled();
      const t = tabs[n - 1];
      // As in the terminal app, the open tab stays on its section.
      if (t.id !== tab || !t.sections.some((s) => s.id === section)) go(t.id, t.sections[0].id);
      return;
    }
    if (sectionKeys.current?.(name)) handled();
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const value = useMemo(
    () => ({ actions, perform, select, setKeys, say, openPalette: () => setLayer({ kind: "palette" }), notice }),
    [actions, perform, setKeys, say, notice],
  );
  return (
    <ActionsContext value={value}>
      {children}
      {layer?.kind === "palette" && <Palette tab={tab} section={section} onPick={pick} onClose={close} />}
      {layer?.kind === "keys" && <KeysDialog actions={actions} onClose={close} />}
      {layer?.kind === "stock" && (
        <StockDialog
          onGo={(symbol) => {
            close();
            go("stocks", symbol); // the stock page, /stocks/<SYMBOL> (#344)
          }}
          onClose={close}
        />
      )}
      {layer?.kind === "ask" && (
        <AskDialog form={layer.form} onClose={close} />
      )}
      {layer?.kind === "confirm" && (
        <ConfirmDialog
          confirmation={layer.confirmation}
          onYes={() => {
            close();
            layer.onYes();
          }}
          onNo={() => {
            close();
            say("Cancelled. Nothing was changed.");
            layer.onNo();
          }}
        />
      )}
      {layer?.kind === "form" && (
        <FormDialog
          key={layer.form.title}
          form={layer.form}
          // A submit may open the next layer, such as a confirmation; closing
          // the form then leaves that one open.
          onDone={() => setLayer((l) => (l?.kind === "form" && l.form === layer.form ? undefined : l))}
          onClose={() => setLayer((l) => (l?.kind === "form" && l.form === layer.form ? undefined : l))}
        />
      )}
    </ActionsContext>
  );
}

/** Notice is the line at the foot of the page that actions write to. */
export function Notice() {
  const { notice } = useActions();
  return (
    <p role="status" className={cn(notice && "border-t px-3 py-1", toneClass[notice?.tone ?? "none"])}>
      {notice?.text}
    </p>
  );
}
