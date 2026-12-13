// A row's text lines, read from a local route when the row is opened, as the
// terminal app reads a service's log when its row opens. The lines are read
// once; Reload reads them again. A run's output, which has a stream, is
// followed over server-sent events while the run runs (web/src/jobs/stream.ts)
// and read once when the stream drops or the run has ended. A followed log
// stays scrolled to its newest line unless the reader scrolled up.
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useOutputStream } from "@/jobs/stream";
import { readService } from "@/lib/api";

type Lines = { lines: string[]; state?: string };

export function LogLines({ heading, path, stream, follow = false, empty = "The log has no lines." }: { heading: string; path: string; stream?: string; follow?: boolean; empty?: string }) {
  const live = useOutputStream(stream);
  // While the stream runs, the page needs no read. Once it has dropped, or the
  // run has ended and the row no longer has a stream, it reads once.
  const streaming = stream !== undefined && !live.dropped;
  const query = useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => readService<Lines>(path, signal),
    enabled: !streaming,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const pre = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);
  // The streamed lines stay on screen until the read that follows them answers.
  const lines = streaming ? live.held?.lines : (query.data?.lines ?? live.held?.lines);
  useLayoutEffect(() => {
    if (follow && atEnd.current && pre.current) pre.current.scrollTop = pre.current.scrollHeight;
  }, [follow, lines]);
  return (
    <div className="mt-3">
      <div className="mb-1 flex items-center gap-2">
        <h3 className="flex-1 font-semibold text-tone-title">{heading}</h3>
        <Button variant="ghost" size="sm" onClick={() => (stream !== undefined ? live.reconnect() : void query.refetch())} disabled={streaming ? false : query.isFetching}>
          Reload
        </Button>
      </div>
      {live.dropped && stream !== undefined && <p className="mb-1 text-xs text-tone-dim">The live stream ended before the run did. This is the output when it was read; Reload follows it again.</p>}
      {!streaming && query.error ? (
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
