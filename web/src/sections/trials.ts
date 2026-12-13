// Research › Trials, copied from trialsPane in internal/cli/tui_sections.go:
// each strategy family's registered trials, in the service's order, from
// GET /v1/trading-records. TestWebResearchRecordsFixture writes Go's rows for
// testdata/research-records-input.json to testdata/research-records.json, and
// research-records.test.ts expects the same rows here.
import type { storage } from "@/api/types.gen";
import { plainText } from "@/lib/money";
import { timeCell, type Pane, type Row } from "@/table/pane";

const note = "Every trial counts against the family: more tries need stronger evidence to pass.";

export function trialsPane(records: storage.TradingRecords, now: Date): Pane {
  const rows: Row[] = (records.trials ?? []).map((t) => ({
    key: t.family,
    cells: [{ text: plainText(t.family) }, { text: String(t.starts), num: t.starts }, timeCell(t.last, now)],
    detail: { title: plainText(t.family), parts: [{ value: t }, { lines: [{ kind: "meta", text: note }] }] },
  }));
  return {
    columns: [
      { id: "strategy-family", title: "Strategy family" },
      { id: "trials", title: "Trials", width: 8, right: true },
      { id: "latest", title: "Latest", width: 13 },
    ],
    rows,
    empty: "No strategy trial is registered.",
  };
}
