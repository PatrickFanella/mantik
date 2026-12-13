// The Stocks tab's two lists: the latest market scan and every stock's stored
// close. A row of either opens the stock's page.
import type { marketscan, service } from "@/api/types.gen";
import type { ServiceError } from "@/lib/api";
import type { Pane } from "@/table/pane";
import { allStocksPane, scanPane } from "./market";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

// As the terminal app's marketScan does, a 404 means the service has no scan yet.
const recoverNoScan = (err: ServiceError): marketscan.Scan | null | undefined => (err.status === 404 ? null : undefined);

export function ScanSection(props: SectionProps) {
  return <TableSection path="/v1/market/scan" toPane={scanPane} recover={recoverNoScan} {...props} />;
}

// About 13,200 rows are built from one answer. A read that finds the same
// answer (the query keeps the old object then) gets the same pane back, so
// nothing below it is rebuilt.
const panes = new WeakMap<service.MarketCloses, Pane>();

export function closesPane(closes: service.MarketCloses): Pane {
  let pane = panes.get(closes);
  if (!pane) {
    pane = allStocksPane(closes);
    panes.set(closes, pane);
  }
  return pane;
}

export function AllStocksSection(props: SectionProps) {
  return <TableSection path="/v1/market/closes" toPane={closesPane} {...props} />;
}
