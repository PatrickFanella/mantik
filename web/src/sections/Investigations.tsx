import { investigationsPane, type InvestigationsAnswer } from "./investigations";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

const toPane = (answer: InvestigationsAnswer, readAt: Date) => investigationsPane(answer, readAt);

// Notes are advisory research, not evidence; the page says so in each note.
export function InvestigationsSection(props: SectionProps) {
  return <TableSection path="/api/investigations" toPane={toPane} {...props} />;
}
