// Research › Cases, News cases, Questions, Trials and Methods: read-only
// tables of the service's record lists.
import type { Pane } from "@/table/pane";
import { recordListPane, researchCases, researchMethods, researchNewsCases, researchQuestions, type RecordListSpec } from "./research-records";
import { TableSection } from "./TableSection";
import { trialsPane } from "./trials";
import type { SectionProps } from "./types";

// Each pane function is made once, so a re-render keeps the table's rows.
const listPane = (spec: RecordListSpec) => (answer: unknown, readAt: Date): Pane => recordListPane(spec, answer, readAt);
const casesPane = listPane(researchCases);
const newsPane = listPane(researchNewsCases);
const questionsPane = listPane(researchQuestions);
const methodsPane = listPane(researchMethods);

export function CasesSection(props: SectionProps) {
  return <TableSection path={researchCases.path} toPane={casesPane} {...props} />;
}

export function NewsCasesSection(props: SectionProps) {
  return <TableSection path={researchNewsCases.path} toPane={newsPane} {...props} />;
}

export function QuestionsSection(props: SectionProps) {
  return <TableSection path={researchQuestions.path} toPane={questionsPane} {...props} />;
}

// Trials reads the same route as Trading › Windows and Tests.
export function TrialsSection(props: SectionProps) {
  return <TableSection path="/v1/trading-records" toPane={trialsPane} {...props} />;
}

export function MethodsSection(props: SectionProps) {
  return <TableSection path={researchMethods.path} toPane={methodsPane} {...props} />;
}
