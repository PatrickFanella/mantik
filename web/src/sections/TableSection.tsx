// A section that reads one service path, refetches it on the section's
// interval and shows it as a table whose rows open to their details.
import { useEffect, useMemo, useRef } from "react";
import { ActionMenu } from "@/actions/ActionMenu";
import { useActions } from "@/actions/ActionsProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useServiceRead, type ServiceError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DataTable, toneClass, useDataTable, visibleRows } from "@/table/DataTable";
import { Facts } from "@/table/Facts";
import { useKeepPlace } from "@/table/keepPlace";
import type { Pane, Row } from "@/table/pane";
import { CloseButton, RowDetail } from "@/table/RowDetail";
import { ReadStatus } from "./ReadStatus";
import type { SectionProps } from "./types";

const noPane: Pane = { columns: [], rows: [], empty: "" };

interface TableSectionProps<T> extends SectionProps {
  /** path is the service route, read through mantik web's /v1 forward. */
  path: string;
  /** read replaces the single GET of path, for a section that needs two. */
  read?: (path: string, signal?: AbortSignal) => Promise<T>;
  /** toPane turns the answer into the table; readAt is when it was read. */
  toPane: (data: T, readAt: Date) => Pane;
  /** recover turns a failed read into an answer, or throws a better error. */
  recover?: (err: ServiceError) => T | undefined;
  /** onOpen replaces opening the row's details, for a section whose rows go elsewhere. */
  onOpen?: (key: string) => void;
}

/** Read is what a table needs to know of a read: a TanStack query result fits. */
export interface Read<T> {
  data: T | undefined;
  error: Error | null;
  dataUpdatedAt: number;
  refetch: () => unknown;
}

/** TableSection reads one service path. */
export function TableSection<T>({ path, read, recover, ...props }: TableSectionProps<T>) {
  const query = useServiceRead<T>(path, props.everySeconds, { read, recover });
  return <ReadTable query={query} {...props} />;
}

/** ReadTable shows a read as a table. A section that reads several routes
 * combines them into one Read and uses this. */
export function ReadTable<T>({ query, toPane, onOpen, everySeconds, view, setView }: Omit<TableSectionProps<T>, "path" | "read" | "recover"> & { query: Read<T> }) {
  const pane = useMemo(() => (query.data === undefined ? undefined : toPane(query.data, new Date(query.dataUpdatedAt))), [query.data, query.dataUpdatedAt, toPane]);
  const table = useDataTable(pane ?? noPane, view, setView);
  const rows = visibleRows(table);
  const opened = view.row === undefined ? undefined : pane?.rows.find((r) => r.key === view.row);
  const close = () => setView({ row: undefined }, true);
  const scroller = useRef<HTMLDivElement>(null);
  useKeepPlace(scroller, pane);

  // Keys and the palette act on the opened row.
  const { actions, select } = useActions();
  useEffect(() => {
    select(opened);
    return () => select(undefined);
  }, [opened, select]);
  const rowMenu = (r: Row) => <ActionMenu actions={actions} row={r} label={`Actions for ${r.cells[0]?.text || r.key}`} />;

  let body;
  if (!pane) {
    body = query.error ? (
      <div className="space-y-2 p-3">
        <p className="text-tone-bad">{query.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    ) : (
      <p className="p-3 text-tone-dim">Reading…</p>
    );
  } else if (pane.rows.length === 0) {
    body = <p className="p-3 text-tone-dim">{pane.empty}</p>;
  } else {
    body = (
      <>
        <DataTable table={table} pane={pane} opened={view.row} onOpen={onOpen ?? ((key) => setView({ row: key }, true))} rowMenu={actions.length > 0 ? rowMenu : undefined} />
        {rows.length === 0 && (
          <div className="flex items-center gap-2 p-3 text-tone-dim">
            No row matches “{view.q}”.
            <Button variant="link" size="sm" className="px-0" onClick={() => setView({ q: undefined })}>
              Clear the filter
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
        <Input
          type="search"
          data-section-filter
          className="h-7 w-full sm:w-60"
          placeholder="Filter"
          aria-label="Filter rows"
          value={view.q ?? ""}
          onChange={(e) => setView({ q: e.target.value || undefined })}
          onKeyDown={(e) => {
            // As in the terminal app: Enter keeps the filter and leaves it, Esc clears it.
            if (e.key === "Escape") setView({ q: undefined });
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
        />
        {pane && pane.rows.length > 0 && (
          <span className="text-xs text-tone-dim tabular-nums">
            {view.q ? `${rows.length} of ${pane.rows.length}` : pane.rows.length === 1 ? "1 row" : `${pane.rows.length} rows`}
          </span>
        )}
        <ReadStatus className="sm:ml-auto" everySeconds={everySeconds} read={{ hasData: pane !== undefined, dataUpdatedAt: query.dataUpdatedAt, error: query.error }} />
        <ActionMenu actions={actions.filter((a) => !a.needsRow)} row={opened} label="Actions on this page" text="Actions" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div ref={scroller} className={cn("min-h-0 min-w-0 flex-1 overflow-auto [overflow-anchor:none]", view.row !== undefined && "hidden lg:block")}>
          {pane?.head && <Facts facts={pane.head} className="border-b p-3" />}
          {pane?.headLines && pane.headLines.length > 0 && (
            <div className="space-y-0.5 border-b px-3 py-2">
              {pane.headLines.map((line, i) => (
                <p key={i}>
                  {line.map((piece, j) => (
                    <span key={j} className={toneClass[piece.tone ?? "none"]}>
                      {piece.text}
                    </span>
                  ))}
                </p>
              ))}
            </div>
          )}
          {body}
        </div>
        {view.row !== undefined && (
          <aside aria-label="Opened row" className="min-h-0 w-full overflow-auto p-3 lg:w-[32rem] lg:flex-none lg:border-l">
            {opened?.detail ? (
              <RowDetail detail={opened.detail} onClose={close} menu={rowMenu(opened)} />
            ) : (
              <div className="flex items-start gap-2">
                <p className="flex-1 text-tone-dim">{pane ? `This section has no row “${view.row}” now.` : "Reading…"}</p>
                <CloseButton onClose={close} />
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
