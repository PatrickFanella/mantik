// Runs › Start a run (startRuns.ts), Runs › Output and Runs › All commands (runs.ts).
import { useQuery } from "@tanstack/react-query";
import { commandsPane, jobsPane, type CommandList, type JobList } from "./runs";
import { startRunsPane } from "./startRuns";
import { ReadTable, TableSection } from "./TableSection";
import type { SectionProps } from "./types";

/** StartSection lists what can be started. Enter starts the run under the
 * cursor, as the terminal app's does (the action in registry.ts). The list is
 * fixed, so "reading" it reads nothing; it still counts as read on the
 * section's interval, like the others. */
export function StartSection(props: SectionProps) {
  const query = useQuery({ queryKey: ["runs/start"], queryFn: async () => null, refetchInterval: props.everySeconds * 1000 });
  return <ReadTable<null> query={query} toPane={startRunsPane} {...props} />;
}

/** OutputSection lists the runs mantik web started, every second, as the
 * terminal app does. An opened run shows its output and follows it. */
export function OutputSection(props: SectionProps) {
  return <TableSection<JobList> path="/api/jobs" toPane={jobsPane} {...props} />;
}

/** CommandsSection lists every command; an opened one shows its --help. */
export function CommandsSection(props: SectionProps) {
  return <TableSection<CommandList> path="/api/commands" toPane={commandsPane} {...props} />;
}
