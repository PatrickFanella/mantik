// A row's text lines, read from a local route when the row is opened, as the
// terminal app reads a service's log when its row opens. The lines are read
// once; Reload reads them again.
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { readService } from "@/lib/api";

export function LogLines({ heading, path }: { heading: string; path: string }) {
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => readService<{ lines: string[] }>(path, signal), retry: false, refetchOnWindowFocus: false });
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
      ) : query.data === undefined ? (
        <p className="text-tone-dim">Reading…</p>
      ) : query.data.lines.length === 0 ? (
        <p className="text-tone-dim">The log has no lines.</p>
      ) : (
        <pre aria-label={heading} className="max-h-[60vh] overflow-auto whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">
          {query.data.lines.join("\n")}
        </pre>
      )}
    </div>
  );
}
