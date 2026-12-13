// The key handler, the palette, the keys box and the confirmation dialog, for
// the whole app. Sections read their actions and run them through
// useActions().
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { toneClass } from "@/table/DataTable";
import type { Row, Tone } from "@/table/pane";
import { cn } from "@/lib/utils";
import { ConfirmDialog, KeysDialog } from "./Dialogs";
import { focusFilter, isControl, isTextField, keyName, layerOpen } from "./keys";
import { Palette } from "./Palette";
import type { PaletteChoice } from "./palette";
import { actionsFor } from "./registry";
import type { Action, Confirmation } from "./types";

interface ActionsValue {
  /** actions are the open section's, from the registry. */
  actions: Action[];
  /** perform runs an action on row: after the dialog when it asks for one. */
  perform: (action: Action, row?: Row) => void;
  /** select names the row that keys and the palette act on. A section sets
   * it to its opened row; #378 makes it the row under the cursor. */
  select: (row?: Row) => void;
  openPalette: () => void;
  notice?: { text: string; tone: Tone };
}

const ActionsContext = createContext<ActionsValue>({ actions: [], perform: () => {}, select: () => {}, openPalette: () => {} });

export function useActions() {
  return useContext(ActionsContext);
}

type Layer = { kind: "palette" } | { kind: "keys" } | { kind: "confirm"; action: Action; row?: Row; confirmation: Confirmation };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ActionsProvider({ children }: { children: ReactNode }) {
  const { tab, section } = useParams({ strict: false }) as { tab?: string; section?: string };
  const navigate = useNavigate();
  const actions = actionsFor(tab, section);
  const [selected, select] = useState<Row>();
  const [layer, setLayer] = useState<Layer>();
  const [notice, setNotice] = useState<{ text: string; tone: Tone }>();
  const close = useCallback(() => setLayer(undefined), []);

  // The terminal app clears its status line after 12 seconds.
  const say = useCallback((text: string, tone: Tone = "none") => setNotice({ text, tone }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), 12_000);
    return () => clearTimeout(t);
  }, [notice]);

  const run = useCallback(
    (action: Action, row?: Row) => {
      try {
        const done = action.run({ row, say });
        if (done instanceof Promise) done.catch((e: unknown) => say(message(e), "bad"));
      } catch (e) {
        say(message(e), "bad");
      }
    },
    [say],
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
        setLayer({ kind: "confirm", action, row, confirmation: action.confirm({ row, say }) });
      } catch (e) {
        say(message(e), "bad");
      }
    },
    [run, say],
  );

  const pick = (c: PaletteChoice) => {
    setLayer(undefined);
    if (c.kind === "action" && c.here) {
      perform(c.action, selected);
      return;
    }
    void navigate({ to: "/$tab/$section", params: { tab: c.tab, section: c.section } });
    if (c.kind === "action") perform(c.action); // another section's row is not open yet
  };

  // One handler, in the terminal app's order: an open dialog or menu first,
  // then a focused text field, then the section's actions, then the app's
  // own keys. It listens while capturing, so a section's key wins over what
  // the focused row would do with it.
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
      // #378 adds the movement keys here.
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const value = useMemo(() => ({ actions, perform, select, openPalette: () => setLayer({ kind: "palette" }), notice }), [actions, perform, notice]);
  return (
    <ActionsContext value={value}>
      {children}
      {layer?.kind === "palette" && <Palette tab={tab} section={section} onPick={pick} onClose={close} />}
      {layer?.kind === "keys" && <KeysDialog actions={actions} onClose={close} />}
      {layer?.kind === "confirm" && (
        <ConfirmDialog
          confirmation={layer.confirmation}
          onYes={() => {
            close();
            run(layer.action, layer.row);
          }}
          onNo={() => {
            close();
            say("Cancelled. Nothing was changed.");
          }}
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
