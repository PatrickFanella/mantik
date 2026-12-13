// The stock actions the terminal app's stockActions (internal/cli/tui_stocks.go)
// gives every section whose rows are stocks. A row carries its symbol in
// row.detail.stock, or links to its page.
import { toggleWatch } from "@/lib/watchlist";
import type { Row } from "@/table/pane";
import type { Action } from "./types";

/** stockOf is the symbol a row stands for, or undefined. */
export function stockOf(row: Row | undefined): string | undefined {
  if (!row) return undefined;
  if (row.detail?.stock) return row.detail.stock;
  return row.link?.params.tab === "stocks" ? row.link.params.section : undefined;
}

export const stockActions: Action[] = [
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
];
