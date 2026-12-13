// Trading › Collector, copied from collectorPane in internal/cli/tui_sections.go:
// the collector's recent runs from its journal, newest first, as GET
// /api/collector lists them (web.Collector). The server says what came of each
// run, with the windows it reads from the service. TestWebCollectorFixture
// writes Go's rows for testdata/collector.json to testdata/collector-rows.json,
// and collector.test.ts expects the same rows here.
import { plain } from "@/lib/text";
import { timeCell, type Pane, type Row, type Tone } from "@/table/pane";

/** CollectorRun is web.CollectorRun in internal/web/collector.go. */
export interface CollectorRun {
  /** number counts runs from the oldest, which is 1; it names the row. */
  number: number;
  at: string;
  state: string;
  why: string;
  tone: Tone;
  window: string;
  /** record is the whole journal entry (service.QualCycleRecord). */
  record: Record<string, unknown>;
}

/** CollectorAnswer is web.Collector. */
export interface CollectorAnswer {
  /** configured says whether a settings file names a collector here. */
  configured: boolean;
  settings_file: string;
  runs: CollectorRun[];
}

/** collectorUnit is the unit `a` starts and `v` reads the log of: collectorUnit
 * in internal/cli/tui_actions.go. */
export const collectorUnit = "mantik-qual-collect.service";

/** collectorWarning is what the terminal app says before it runs the
 * collector now (runCollector in internal/cli/tui_actions.go). */
export const collectorWarning =
  "The collector reads prices now and hands them to the supervisor, as it does on its schedule. It records a real run in the open trading window, and the supervisor may trade paper money from it.";

/** collectorPane builds the table; now writes the times. */
export function collectorPane(answer: CollectorAnswer, now: Date): Pane {
  const rows = answer.runs.map(
    (run): Row => ({
      key: String(run.number),
      cells: [timeCell(run.at, now), { text: plain(run.state), tone: run.tone }, { text: plain(run.window) }, { text: plain(run.why) }],
      detail: { title: "Collector run", parts: [{ value: run.record }] },
    }),
  );
  return {
    columns: [
      { id: "run", title: "Run", width: 13 },
      { id: "result", title: "Result", width: 10 },
      { id: "window", title: "Window", width: 24, optional: true },
      { id: "why", title: "Why" },
    ],
    rows,
    empty: answer.configured
      ? "The collector has not run on this machine yet."
      : `No collector is set up on this machine. It is configured in ${answer.settings_file}.`,
  };
}
