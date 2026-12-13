import { briefsPane, type BriefsAnswer } from "./briefs";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

const toPane = (answer: BriefsAnswer) => briefsPane(answer);

export function BriefsSection(props: SectionProps) {
  return <TableSection path="/api/briefs" toPane={toPane} {...props} />;
}
