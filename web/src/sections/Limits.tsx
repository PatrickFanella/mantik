// Social › Limits: how much room is left. It is a page, not a table, as in the
// terminal app.
import type { socialwatch } from "@/api/types.gen";
import { Button } from "@/components/ui/button";
import { useServiceRead } from "@/lib/api";
import { plain } from "@/lib/words";
import { toneClass } from "@/table/DataTable";
import { limitsView } from "./limits";
import { ReadStatus } from "./ReadStatus";
import type { SectionProps } from "./types";

const barClass = { none: "bg-foreground", dim: "bg-tone-dim", good: "bg-tone-good", bad: "bg-tone-bad", warn: "bg-tone-warn" } as const;

export function LimitsSection({ everySeconds }: SectionProps) {
  const catalog = useServiceRead<socialwatch.Catalog>("/v1/social-history", everySeconds);
  // Without these two the page still says what it can, as the terminal app does.
  const sent = useServiceRead<{ records: unknown[] | null }>("/v1/social-research-dispatches", everySeconds);
  const delays = useServiceRead<socialwatch.DelayProfile>("/v1/social-delay-profile", everySeconds);
  const view = catalog.data ? limitsView(catalog.data, sent.data ? (sent.data.records ?? []).length : undefined, delays.data) : undefined;

  let body;
  if (!view) {
    body = catalog.error ? (
      <div className="space-y-2 p-3">
        <p className="text-tone-bad">{catalog.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void catalog.refetch()}>
          Try again
        </Button>
      </div>
    ) : (
      <p className="p-3 text-tone-dim">Reading…</p>
    );
  } else {
    body = (
      <div className="max-w-2xl space-y-4 p-3">
        <h2 className="font-semibold text-tone-title">How much room is left</h2>
        {view.bars.map((b) => (
          <div key={b.name}>
            <p>
              {b.name}: {b.used} of {b.limit}
            </p>
            <div
              role="progressbar"
              aria-label={b.name}
              aria-valuemin={0}
              aria-valuemax={b.limit}
              aria-valuenow={b.used}
              data-tone={b.tone}
              className="mt-1 h-2 overflow-hidden rounded-full bg-muted"
            >
              <div className={`h-full ${barClass[b.tone]}`} style={{ width: `${b.share * 100}%` }} />
            </div>
          </div>
        ))}
        {view.archive && <p>{view.archive}</p>}
        <p className={toneClass.dim}>{view.note}</p>
        {view.delays.map((g) => (
          <section key={g.heading} aria-label={g.heading}>
            <h3 className="mb-1 font-semibold text-tone-title">{plain(g.heading)}</h3>
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 text-sm sm:grid-cols-[minmax(6rem,11rem)_1fr]">
              {g.facts.map(([name, text]) => (
                <div key={name} className="contents">
                  <dt className="text-tone-dim">{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
        <ReadStatus className="sm:ml-auto" everySeconds={everySeconds} read={{ hasData: catalog.data !== undefined, dataUpdatedAt: catalog.dataUpdatedAt, error: catalog.error }} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
    </div>
  );
}
