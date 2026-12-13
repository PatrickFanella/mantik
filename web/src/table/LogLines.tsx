// A row's text lines, read from a local route when the row is opened, as the
// terminal app reads a service's log when its row opens. The lines are read
// once; Reload reads them again. A followed log, a run's output, is read every
// second until the answer says the run has ended, and stays scrolled to its
// newest line unless the reader scrolled up.
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { readService } from "@/lib/api";

type Lines = { lines: string[]; state?: string };

export function LogLines({ heading, path, follow = false, empty = "The log has no lines." }: { heading: string; path: string; follow?: boolean; empty?: string }) {
  const query = useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => readService<Lines>(path, signal),
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: follow ? (q) => (q.state.data?.state === "running" ? 1000 : false) : false,
  });
  const pre = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);
  const lines = query.data?.lines;
  useLayoutEffect(() => {
    if (follow && atEnd.current && pre.current) pre.current.scrollTop = pre.current.scrollHeight;
  }, [follow, lines]);
  return (
    <div className="mt-3">
      <div className="mb-1 flex items-center gap-2">
        <h3 className="flex-1 font-semibold text-tone-title">{heading}</h3>
        <Button variant="ghost" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
          Reload
        </Button>
      </div>
      {query.error ? (
        <p className="text-tone-bad">{query.error.message}</p>
      ) : lines === undefined ? (
        <p className="text-tone-dim">Reading…</p>
      ) : lines.length === 0 ? (
        <p className="text-tone-dim">{empty}</p>
      ) : (
        <pre
          ref={pre}
          aria-label={heading}
          className="max-h-[60vh] overflow-auto whitespace-pre-wrap text-xs [overflow-wrap:anywhere]"
          onScroll={(e) => {
            const el = e.currentTarget;
            atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          }}
        >
          {lines.join("\n")}
        </pre>
      )}
    </div>
  );
}
