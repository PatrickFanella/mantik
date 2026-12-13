// Runs › Output and Runs › All commands (runs.ts).
import { commandsPane, jobsPane, type CommandList, type JobList } from "./runs";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

/** OutputSection lists the runs mantik web started, every second, as the
 * terminal app does. An opened run shows its output and follows it. */
export function OutputSection(props: SectionProps) {
  return <TableSection<JobList> path="/api/jobs" toPane={jobsPane} {...props} />;
}

/** CommandsSection lists every command; an opened one shows its --help. */
export function CommandsSection(props: SectionProps) {
  return <TableSection<CommandList> path="/api/commands" toPane={commandsPane} {...props} />;
}
