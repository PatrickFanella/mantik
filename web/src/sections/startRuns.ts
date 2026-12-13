// Runs › Start a run, copied from loadRuns in internal/cli/tui_actions.go: one
// row per run in tuiRuns, with what it does. The runs themselves, and what
// starting each does, are in web/src/actions/runs.ts.
import { runs } from "@/actions/runs";
import { plain } from "@/lib/text";
import type { Pane } from "@/table/pane";

export function startRunsPane(): Pane {
  return {
    columns: [
      { id: "run", title: "Run", width: 36 },
      { id: "what", title: "What it does" },
    ],
    rows: runs.map((r) => ({
      key: r.title,
      cells: [{ text: plain(r.title) }, { text: plain(r.about), tone: "dim" as const }],
      detail: { title: r.title, parts: [{ lines: [{ kind: "text" as const, text: r.about }] }] },
    })),
    empty: "",
  };
}
