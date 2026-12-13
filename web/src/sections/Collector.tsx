import { collectorPane, type CollectorAnswer } from "./collector";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

/** CollectorSection lists the collector's runs, read from GET /api/collector. */
export function CollectorSection(props: SectionProps) {
  return <TableSection<CollectorAnswer> path="/api/collector" toPane={collectorPane} {...props} />;
}
