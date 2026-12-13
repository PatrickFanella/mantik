// Trading's Windows, Tests, Ideas and Decisions: read-only tables.
import { useQueries } from "@tanstack/react-query";
import { ServiceError, readService } from "@/lib/api";
import { decisionParts, decisionsPane } from "./decisions";
import { gatesPane } from "./gates";
import { type IdeasAnswer, ideasPane } from "./ideas";
import { ReadTable, TableSection } from "./TableSection";
import type { SectionProps } from "./types";
import { windowsPane } from "./windows";

// Windows and Tests read the same route, as the terminal app's do.
export function WindowsSection(props: SectionProps) {
  return <TableSection path="/v1/trading-records" toPane={windowsPane} {...props} />;
}

export function GatesSection(props: SectionProps) {
  return <TableSection path="/v1/trading-records" toPane={gatesPane} {...props} />;
}

// The registered ideas are built into mantik, so mantik web answers them.
const ideas = (answer: IdeasAnswer) => ideasPane(answer);

export function IdeasSection(props: SectionProps) {
  return <TableSection path="/api/ideas" toPane={ideas} {...props} />;
}

// A route the service does not offer (404) is left out, not an error.
async function readOffered(path: string, signal: AbortSignal): Promise<unknown> {
  try {
    return await readService<unknown>(path, signal);
  } catch (err) {
    if (err instanceof ServiceError && err.status === 404) return null;
    throw err;
  }
}

// combine keeps one answer per route, the oldest read time and the first error.
function combine(results: { data: unknown; error: Error | null; dataUpdatedAt: number; refetch: () => unknown }[]) {
  return {
    data: results.every((r) => r.data !== undefined) ? results.map((r) => r.data) : undefined,
    error: results.find((r) => r.error)?.error ?? null,
    dataUpdatedAt: Math.min(...results.map((r) => r.dataUpdatedAt)),
    refetch: () => Promise.all(results.map((r) => r.refetch())),
  };
}

export function DecisionsSection({ everySeconds, ...props }: SectionProps) {
  const query = useQueries({
    queries: decisionParts.map((p) => ({
      queryKey: [p.path, "optional"],
      queryFn: ({ signal }: { signal: AbortSignal }) => readOffered(p.path, signal),
      refetchInterval: everySeconds * 1000,
      retry: false,
    })),
    combine,
  });
  return <ReadTable query={query} toPane={decisionsPane} everySeconds={everySeconds} {...props} />;
}
