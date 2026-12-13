import type { storage } from "@/api/types.gen";
import { dataPane } from "./data";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

const toPane = (records: storage.TradingRecords) => dataPane(records);

export function DataSection(props: SectionProps) {
  return <TableSection path="/v1/trading-records" toPane={toPane} {...props} />;
}
