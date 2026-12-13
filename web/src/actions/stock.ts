// The actions of a section whose rows are stocks, in the terminal app's order
// (stockActions in internal/cli/tui_stocks.go). A stock row carries its
// symbol in row.detail.stock. A key joins this list when its action is built.
import type { Action } from "./types";

export const stockActions: Action[] = [
  {
    key: "t",
    label: "theories tried",
    needsRow: true,
    run: ({ row, say, openRecords }) => {
      const symbol = row?.detail?.stock;
      if (!symbol) {
        say("This row is not a stock.", "warn");
        return;
      }
      openRecords(`/v1/theory-records/stocks/${encodeURIComponent(symbol)}`);
    },
  },
];
