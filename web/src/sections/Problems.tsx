import type { domain } from "@/api/types.gen";
import { problemsPane, problemsPath } from "./problems";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

const toPane = (page: domain.ExceptionPage, readAt: Date) => problemsPane(page, readAt);

export function ProblemsSection(props: SectionProps) {
  return <TableSection path={problemsPath} toPane={toPane} {...props} />;
}
