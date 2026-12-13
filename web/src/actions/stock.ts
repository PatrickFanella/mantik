// The stock actions the terminal app's stockActions (internal/cli/tui_stocks.go)
// gives every section whose rows are stocks, in its order. A row carries its
// symbol in row.detail.stock, or links to its page. A key joins this list when
// its action is built.
import { toggleWatch } from "@/lib/watchlist";
import type { Row } from "@/table/pane";
import { askInvestigate } from "./investigate";
import type { Action } from "./types";

/** stockOf is the symbol a row stands for, or undefined. */
export function stockOf(row: Row | undefined): string | undefined {
  if (!row) return undefined;
  if (row.detail?.stock) return row.detail.stock;
  return row.link?.params.tab === "stocks" ? row.link.params.section : undefined;
}

export const stockActions: Action[] = [
  {
    key: "i",
    label: "investigate",
    needsRow: false,
    // A market scan row brings the scan's question; any other row, its stock.
    run: (ctx) => askInvestigate(ctx, stockOf(ctx.row) ?? "", ctx.row?.detail?.question ?? ""),
  },
  {
    key: "w",
    label: "watch or unwatch",
    needsRow: true,
    run: async ({ row, say, reload }) => {
      const symbol = stockOf(row);
      if (!symbol) return;
      if (await toggleWatch(symbol)) say(`${symbol} is on your watchlist.`, "good");
      else say(`${symbol} is off your watchlist.`);
      reload?.();
    },
  },
  {
    key: "t",
    label: "theories tried",
    needsRow: true,
    run: ({ row, say, openRecords }) => {
      const symbol = stockOf(row);
      if (!symbol) {
        say("This row is not a stock.", "warn");
        return;
      }
      openRecords(`/v1/theory-records/stocks/${encodeURIComponent(symbol)}`);
    },
  },
];
