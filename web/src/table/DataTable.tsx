// The table every section uses: TanStack Table sorts and filters the rows of
// a Pane, and the URL holds the filter, the sort and the opened row.
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Link, useRouter } from "@tanstack/react-router";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { TableView } from "@/layout/search";
import { cn } from "@/lib/utils";
import { StockLinks } from "./StockLinks";
import { compareText, matches, numericColumn, type Pane, type Row, type Tone } from "./pane";

const features = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
});
type Features = typeof features;

export const toneClass: Record<Tone, string> = {
  none: "",
  dim: "text-tone-dim",
  good: "text-tone-good",
  bad: "text-tone-bad",
  warn: "text-tone-warn",
};

// Columns sort like the terminal app's sortRows: by number when any row has
// one (rows without a number last, in either direction), else by text.
function tableColumns(pane: Pane): ColumnDef<Features, Row>[] {
  return pane.columns.map((c, i): ColumnDef<Features, Row> => {
    if (numericColumn(pane, i)) {
      return {
        id: c.id,
        accessorFn: (r) => r.cells[i]?.num,
        sortFn: (a, b, id) => a.getValue<number>(id) - b.getValue<number>(id),
        sortUndefined: "last",
      };
    }
    return {
      id: c.id,
      accessorFn: (r) => r.cells[i]?.text ?? "",
      sortFn: (a, b, id) => compareText(a.getValue<string>(id), b.getValue<string>(id)),
    };
  });
}

/** useDataTable makes the table for pane with view's filter and sort.
 * setView receives the next sort when a heading is pressed. */
export function useDataTable(pane: Pane, view: TableView, setView: (patch: Partial<TableView>) => void) {
  const columns = useMemo(() => tableColumns(pane), [pane]);
  const sorting: SortingState = view.sort && pane.columns.some((c) => c.id === view.sort) ? [{ id: view.sort, desc: view.desc === true }] : [];
  return useTable({
    features,
    columns,
    data: pane.rows,
    state: { sorting, globalFilter: view.q ?? "" },
    onSortingChange: (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      setView({ sort: next[0]?.id, desc: next[0]?.desc || undefined });
    },
    globalFilterFn: (row, _column, value) => matches(row.original, String(value)),
    enableMultiSort: false,
    sortDescFirst: false,
  });
}

export type DataTableInstance = ReturnType<typeof useDataTable>;

/** visibleRows is the filtered, sorted rows of the table. */
export function visibleRows(table: DataTableInstance): Row[] {
  return table.getRowModel().rows.map((r) => r.original);
}

/** virtualFrom is how many rows a table has to be before only the rows in view
 * are drawn. Smaller tables draw every row, so they look and behave as they
 * always did. */
export const virtualFrom = 300;
// A row is one line of text with 4px above and below, and a 1px border; the
// heading is h-8. Rows that turn out taller (wrapped text) are measured.
const rowHeight = 29;
const headingHeight = 32;

interface DataTableProps {
  table: DataTableInstance;
  pane: Pane;
  /** scroller is the element the table scrolls in. A table with more than
   * virtualFrom rows needs it to draw only the rows in view. */
  scroller?: RefObject<HTMLElement | null>;
  opened?: string;
  onOpen: (key: string) => void;
  /** cursor is the key of the row under the cursor. A row that gets the
   * focus, by a key, Tab or a press, becomes the cursor through onCursor. */
  cursor?: string;
  onCursor?: (key: string) => void;
  /** rowMenu, when given, adds a last column with each row's menu. */
  rowMenu?: (row: Row) => ReactNode;
}

export function DataTable({ table, pane, scroller, opened, onOpen, cursor, onCursor, rowMenu }: DataTableProps) {
  const sorted = table.state.sorting[0];
  // Only a row with a link needs the router, so sections without one render
  // outside it.
  const router = useRouter({ warn: false });
  const all = table.getRowModel().rows;
  const virtual = scroller !== undefined && all.length > virtualFrom;
  const { window, body } = useRowWindow(all, virtual, scroller, cursor);
  const shown = window ? window.rows : all.map((tr, i) => ({ tr, i, gap: 0 }));
  const columnCount = pane.columns.length + (rowMenu ? 1 : 0);
  return (
    <Table className="border-separate border-spacing-0">
      <TableHeader className="sticky top-0 z-10 bg-background">
        <TableRow className="hover:bg-transparent">
          {pane.columns.map((c) => {
            const column = table.getColumn(c.id);
            const dir = sorted?.id === c.id ? (sorted.desc ? "desc" : "asc") : undefined;
            return (
              <TableHead
                key={c.id}
                aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
                className={cn("border-b px-0", c.width && "md:w-(--col-w)", c.optional && "hidden md:table-cell")}
                style={c.width ? ({ "--col-w": `${c.width + 2}ch` } as CSSProperties) : undefined}
              >
                <button
                  type="button"
                  onClick={column?.getToggleSortingHandler()}
                  className={cn("inline-flex h-8 w-full items-center gap-1 px-2 hover:text-foreground", c.right && "justify-end", dir && "text-foreground")}
                  title={dir === undefined ? `Sort by ${c.title.toLowerCase()}` : dir === "asc" ? "Sort largest first" : "Back to the original order"}
                >
                  {c.title}
                  {dir === "asc" && <ArrowUp aria-hidden className="size-3.5" />}
                  {dir === "desc" && <ArrowDown aria-hidden className="size-3.5" />}
                </button>
              </TableHead>
            );
          })}
          {rowMenu && (
            <TableHead className="w-0 border-b px-1">
              <span className="sr-only">Actions</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody ref={body}>
        {window && window.before > 0 && <Spacer height={window.before} columns={columnCount} />}
        {shown.map(({ tr, i, gap }) => {
          const r = tr.original;
          const link = r.link;
          const open = () => (link ? void router?.navigate(link) : onOpen(r.key));
          // The spacer sits in the row's own fragment, so the row is not drawn
          // anew when a gap opens or closes before it.
          return (
            <Fragment key={tr.id}>
              {gap > 0 && <Spacer height={gap} columns={columnCount} />}
              <TableRow
                ref={window?.measure}
                data-index={window ? i : undefined}
                data-key={r.key}
                data-state={r.key === opened ? "selected" : undefined}
                data-cursor={r.key === cursor || undefined}
                tabIndex={0}
                // scroll-mt keeps a row scrolled to from under the sticky heading.
                className="cursor-pointer scroll-mt-8 focus-visible:bg-accent focus-visible:outline-none data-cursor:bg-accent data-cursor:[&>td:first-child]:shadow-[inset_3px_0_0_var(--color-primary)]"
                onClick={open}
                onFocus={() => onCursor?.(r.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) open();
                }}
              >
                {pane.columns.map((c, i) => {
                  const cell = r.cells[i];
                  return (
                    <TableCell
                      key={c.id}
                      className={cn(
                        "border-b",
                        c.width ? "whitespace-nowrap" : "[overflow-wrap:break-word]",
                        c.right && "text-right tabular-nums",
                        c.optional && "hidden md:table-cell",
                        toneClass[cell?.tone ?? "none"],
                      )}
                    >
                      {link && i === 0 ? (
                        <Link {...link} onClick={(e) => e.stopPropagation()} className="underline-offset-2 hover:underline">
                          {cell?.text}
                        </Link>
                      ) : cell?.stocks && router ? (
                        <StockLinks symbols={cell.stocks} />
                      ) : (
                        cell?.text
                      )}
                    </TableCell>
                  );
                })}
                {rowMenu && (
                  // The menu acts on the row; pressing it, or keys in it, must not open the row.
                  <TableCell className="w-0 border-b px-1 py-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    {rowMenu(r)}
                  </TableCell>
                )}
              </TableRow>
            </Fragment>
          );
        })}
        {window && window.after > 0 && <Spacer height={window.after} columns={columnCount} />}
      </TableBody>
    </Table>
  );
}

/** Spacer stands for the rows above or below the ones drawn. */
function Spacer({ height, columns }: { height: number; columns: number }) {
  return (
    <tr aria-hidden style={{ height }}>
      <td colSpan={columns} className="border-0 p-0" />
    </tr>
  );
}

type TableRows = ReturnType<DataTableInstance["getRowModel"]>["rows"];

/** useRowWindow draws a long table through TanStack Virtual: only the rows
 * in view and a few around them, with a spacer row for each side to keep the
 * scroll bar true. The cursor row is always drawn, so the focus is never
 * lost, and moving the cursor scrolls it into view. A table that is not
 * virtual has no window. */
function useRowWindow(rows: TableRows, virtual: boolean, scroller: RefObject<HTMLElement | null> | undefined, cursor: string | undefined) {
  const body = useRef<HTMLTableSectionElement>(null);
  // A parent's ref is set after its children's layout effects have run, so
  // the first draw may find no scroller. Draw again once everything is mounted.
  const [, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // margin is how far the first row is from the scroller's top: the facts
  // above the table, and its heading.
  const [margin, setMargin] = useState(0);
  // The facts above can change height at any draw, so it is measured at every
  // one; setMargin ignores a value it already has.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = scroller?.current;
    const first = body.current;
    if (!virtual || !el || !first) return;
    setMargin(Math.round(first.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop));
  });
  const at = useMemo(() => (cursor === undefined || !virtual ? -1 : rows.findIndex((r) => r.original.key === cursor)), [rows, cursor, virtual]);
  const rangeExtractor = useMemo(
    () => (range: Parameters<typeof defaultRangeExtractor>[0]) => {
      const drawn = defaultRangeExtractor(range);
      if (at < 0 || at >= range.count || (at >= drawn[0] && at <= drawn[drawn.length - 1])) return drawn;
      return at < drawn[0] ? [at, ...drawn] : [...drawn, at];
    },
    [at],
  );
  // The virtualizer's functions are not memoized, and nothing here passes them to a memoized component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? rows.length : 0,
    getScrollElement: () => scroller?.current ?? null,
    estimateSize: () => rowHeight,
    overscan: 10,
    scrollMargin: margin,
    scrollPaddingStart: headingHeight,
    getItemKey: (i) => rows[i]?.id ?? i,
    rangeExtractor,
  });

  // The cursor row scrolls into view, and, if the focus was in the table or
  // nowhere (a row that was drawn lost it), takes the focus when it is drawn.
  const wantFocus = useRef<string | undefined>(undefined);
  const moved = useEffectEvent((key: string) => {
    if (!virtual || at < 0) return;
    virtualizer.scrollToIndex(at, { align: "auto" });
    const active = document.activeElement;
    if (!active || active === document.body || body.current?.contains(active)) wantFocus.current = key;
  });
  useEffect(() => {
    if (cursor !== undefined) moved(cursor);
  }, [cursor]);
  const items = virtual ? virtualizer.getVirtualItems() : [];
  // After each draw, a cursor row that was not drawn before may be there.
  useEffect(() => {
    if (wantFocus.current === undefined) return;
    const tr = Array.from(body.current?.querySelectorAll<HTMLElement>("tr[data-key]") ?? []).find((el) => el.dataset.key === wantFocus.current);
    if (!tr) return;
    wantFocus.current = undefined;
    if (document.activeElement !== tr) tr.focus({ preventScroll: true });
  });

  if (!virtual) return { window: undefined, body };
  const first = items[0];
  const last = items[items.length - 1];
  return {
    body,
    window: {
      // The cursor row is drawn even when it is far from the rows in view; a
      // gap stands for the rows between them, so the rows in view stay where
      // the scroller is.
      rows: items.map((item, k) => ({ tr: rows[item.index], i: item.index, gap: k > 0 ? Math.max(0, item.start - items[k - 1].end) : 0 })),
      measure: virtualizer.measureElement,
      before: first ? Math.max(0, first.start - margin) : 0,
      after: last ? Math.max(0, virtualizer.getTotalSize() - (last.end - margin)) : 0,
    },
  };
}
