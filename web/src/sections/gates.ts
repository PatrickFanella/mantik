// Trading › Tests, copied from gatesPane in internal/cli/tui_sections.go.
// testdata/trading.json holds Go's rows for the same records (windows.ts).
import type { storage } from "@/api/types.gen";
import { scalarText } from "@/lib/fields";
import { plainText, wordTone } from "@/lib/money";
import { timeCell, type Pane, type Row, type Tone } from "@/table/pane";
import { jsonPath, textCell } from "./trading-words";

const words = (s: string) => plainText(s).replaceAll("_", " ");

export function gatesPane(records: storage.TradingRecords, now: Date): Pane {
  const rows: Row[] = (records.gates ?? []).map((g) => {
    const name = scalarText(jsonPath(g.spec, "name")) ?? "";
    let result = "not decided";
    let tone: Tone = "warn";
    if (g.decision) {
      result = g.decision.Status.replaceAll("_", " ");
      tone = wordTone(g.decision.Status);
    }
    const parts: { heading?: string; value: unknown }[] = [
      {
        value: {
          Strategy: name,
          Result: result,
          Rules: plainText(g.policy),
          Stocks: (g.assets ?? []).join(", "),
          "Compared with": plainText(g.benchmark),
          Family: plainText(g.family),
        },
      },
    ];
    const checks: Record<string, string> = {};
    for (const c of g.decision?.Checks ?? []) {
      const mark = c.Skipped ? "–" : c.Passed ? "✓" : "✗";
      let key = `${mark} ${words(c.Code)}`;
      for (let n = 2; key in checks; n++) key = `${mark} ${words(c.Code)} #${n}`;
      checks[key] = words(c.Reason);
    }
    if (Object.keys(checks).length > 0) parts.push({ heading: "Checks", value: checks });
    parts.push({ heading: "Full record", value: g });
    return {
      key: g.id,
      cells: [textCell(g.id), { text: plainText(result), tone }, textCell(name), timeCell(g.declared_at, now), textCell((g.assets ?? []).join(" "))],
      detail: { title: plainText(g.id), parts },
    };
  });
  return {
    columns: [
      { id: "test", title: "Test" },
      { id: "result", title: "Result", width: 12 },
      { id: "strategy", title: "Strategy", width: 18 },
      { id: "declared", title: "Declared", width: 13, optional: true },
      { id: "stocks", title: "Stocks", width: 12, optional: true },
    ],
    rows,
    empty: "No strategy has been tested yet.",
  };
}
