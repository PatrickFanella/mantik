// Records › All records and Records › Opened (internal/cli/tui_sections.go:
// loadRecordLists and loadRecordList).
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useServiceRead } from "@/lib/api";
import { fieldName } from "@/lib/fields";
import { plain } from "@/lib/words";
import type { Pane } from "@/table/pane";
import { FieldView } from "@/table/FieldView";
import { openedPane, largestList, servicePath } from "./records";
import { ReadStatus } from "./ReadStatus";
import { ReadTable, TableSection } from "./TableSection";
import type { SectionProps } from "./types";

/** RecordListsAnswer is GET /api/record-lists: internal/recordlists, the list
 * the terminal app shows. */
export interface RecordListsAnswer {
  lists: { title: string; path: string }[] | null;
}

export function listsPane(data: RecordListsAnswer): Pane {
  return {
    columns: [
      { id: "records", title: "Records", width: 42 },
      { id: "path", title: "Service path" },
    ],
    rows: (data.lists ?? []).map((l) => ({ key: l.path, cells: [{ text: plain(l.title) }, { text: plain(l.path), tone: "dim" }] })),
    empty: "The web app has no record lists.",
  };
}

/** RecordListsSection lists the service's catalogues. Pressing one opens it
 * under Opened, as Enter does in the terminal app. */
export function RecordListsSection(props: SectionProps) {
  const navigate = useNavigate();
  const open = useCallback(
    (path: string) => void navigate({ to: "/$tab/$section", params: { tab: "records", section: "list" }, search: { path } }),
    [navigate],
  );
  return <TableSection path="/api/record-lists" toPane={listsPane} onOpen={open} {...props} />;
}

const noPane: Pane = { columns: [], rows: [], empty: "" };
const toOpenedPane = (data: unknown, readAt: Date) => openedPane(data, readAt) ?? noPane;

/** OpenedSection reads any service path: its largest list as a table whose
 * rows open in the field viewer, or the whole answer as one record. The path is
 * in the URL, so Back and a reload show the same answer. */
export function OpenedSection(props: SectionProps) {
  const { view, setView } = props;
  const checked = view.path === undefined ? undefined : servicePath(view.path);
  const open = (path: string) => setView({ path, q: undefined, sort: undefined, desc: undefined, row: undefined }, true);
  let body;
  if (!checked) {
    body = (
      <p className="p-3 text-tone-dim">
        Open a list from{" "}
        <Link to="/$tab/$section" params={{ tab: "records", section: "lists" }} className="underline">
          All records
        </Link>
        , or type a service path above.
      </p>
    );
  } else if ("error" in checked) {
    body = <p className="p-3 text-tone-bad">{checked.error}</p>;
  } else {
    body = <Answer key={`read ${checked.path}`} path={checked.path} {...props} />;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PathBar key={`bar ${view.path ?? ""}`} path={view.path ?? ""} onOpen={open} />
      {body}
    </div>
  );
}

function PathBar({ path, onOpen }: { path: string; onOpen: (path: string) => void }) {
  const [text, setText] = useState(path);
  const [error, setError] = useState<string>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const checked = servicePath(text);
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setError(undefined);
    onOpen(checked.path);
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5">
      <Input
        className="h-7 min-w-0 flex-1 font-mono sm:max-w-xl"
        aria-label="Service path"
        placeholder="/v1/cases"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Button type="submit" size="sm" variant="outline">
        Open
      </Button>
      {error && (
        <p role="alert" className="w-full text-tone-bad">
          {error}
        </p>
      )}
    </form>
  );
}

function Answer({ path, everySeconds, view, setView }: SectionProps & { path: string }) {
  const query = useServiceRead<unknown>(path, everySeconds);
  const list = useMemo(() => (query.data === undefined ? undefined : largestList(query.data)), [query.data]);
  if (list) {
    return (
      <>
        <p className="border-b px-3 py-1.5">
          <span className="font-semibold text-tone-title [overflow-wrap:anywhere]">{path}</span> <span className="text-tone-dim">{fieldName(list.name)}</span>
        </p>
        <ReadTable query={query} toPane={toOpenedPane} everySeconds={everySeconds} view={view} setView={setView} />
      </>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
        <ReadStatus className="sm:ml-auto" everySeconds={everySeconds} read={{ hasData: query.data !== undefined, dataUpdatedAt: query.dataUpdatedAt, error: query.error }} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {query.data !== undefined ? (
          <>
            <h2 className="mb-1 font-semibold text-tone-title [overflow-wrap:anywhere]">{path}</h2>
            <FieldView value={query.data} />
          </>
        ) : query.error ? (
          <div className="space-y-2">
            <p className="text-tone-bad">{query.error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p className="text-tone-dim">Reading…</p>
        )}
      </div>
    </div>
  );
}
