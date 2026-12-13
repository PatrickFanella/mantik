import type { theory, theoryrecord } from "@/api/types.gen";
import { readService } from "@/lib/api";
import { TableSection } from "./TableSection";
import { theoriesPane, theoryOutcomesPane, type TheoriesAnswer } from "./theories";
import type { SectionProps } from "./types";

// The checks and the records are extra, as in the terminal app: when one
// cannot be read, every kept theory reads as waiting, or falls back to its
// check, and the sets still show.
async function readOptional<T>(path: string, signal?: AbortSignal): Promise<T | undefined> {
  try {
    return await readService<T>(path, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    return undefined;
  }
}

async function readTheories(path: string, signal?: AbortSignal): Promise<TheoriesAnswer> {
  const list = await readService<{ sets: theory.Summary[] | null }>(path, signal);
  const [checks, records] = await Promise.all([
    readOptional<{ checks: theory.Check[] | null }>("/v1/theory-checks", signal),
    readOptional<{ records: theoryrecord.Record[] | null }>("/v1/theory-records", signal),
  ]);
  return { sets: list.sets ?? [], checks: checks?.checks ?? [], records: records?.records ?? [] };
}

export function TheoriesSection(props: SectionProps) {
  return <TableSection path="/v1/theories" read={readTheories} toPane={theoriesPane} {...props} />;
}

const toOutcomes = (o: theory.Outcomes) => theoryOutcomesPane(o);

export function TheoryOutcomesSection(props: SectionProps) {
  return <TableSection<theory.Outcomes> path="/v1/theory-outcomes" toPane={toOutcomes} {...props} />;
}
