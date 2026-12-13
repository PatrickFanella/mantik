// System › Data, copied from dataPane in internal/cli/tui_sections.go: the
// cash rates, then the stocks with retained daily prices.
// TestWebDataFixture writes Go's head lines and rows for testdata/trading-records.json
// to testdata/data.json, and data.test.ts expects the same here.
import type { storage } from "@/api/types.gen";
import { stockLink } from "@/lib/stock";
import { isSymbol } from "@/stock/view";
import { plain, plural, trimDecimal } from "@/lib/words";
import type { Pane } from "@/table/pane";

export function dataPane(r: storage.TradingRecords): Pane {
  return {
    columns: [
      { id: "stock", title: "Stock", width: 10 },
      { id: "days", title: "Days", width: 8, right: true },
      { id: "from", title: "From", width: 12 },
      { id: "to", title: "To", width: 12 },
    ],
    rows: (r.daily_bars ?? []).map((b) => ({
      key: b.symbol,
      cells: [{ text: plain(b.symbol) }, { text: String(b.days), num: b.days }, { text: plain(b.first) }, { text: plain(b.last) }],
      link: stockLink(b.symbol),
      // The row follows its link; the detail carries the symbol for the
      // stock actions.
      detail: { title: b.symbol, parts: [], stock: isSymbol(b.symbol) ? b.symbol : undefined },
    })),
    empty: "No daily price is retained.",
    headLines: (r.cash_rates ?? []).map((c) => [
      { text: `Cash rate ${plain(c.series)}: ${trimDecimal(c.percent)}% on ${c.last}` },
      { text: ` (${plural(c.days, "day")})`, tone: "dim" },
    ]),
  };
}
