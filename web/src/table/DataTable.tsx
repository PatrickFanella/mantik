// The table every section uses: TanStack Table sorts and filters the rows of
// a Pane, and the URL holds the filter, the sort and the opened row.
import { useMemo, type CSSProperties, type ReactNode } from "react";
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

interface DataTableProps {
  table: DataTableInstance;
  pane: Pane;
  opened?: string;
  onOpen: (key: string) => void;
  /** cursor is the key of the row under the cursor. A row that gets the
   * focus, by a key, Tab or a press, becomes the cursor through onCursor. */
  cursor?: string;
  onCursor?: (key: string) => void;
  /** rowMenu, when given, adds a last column with each row's menu. */
  rowMenu?: (row: Row) => ReactNode;
}

export function DataTable({ table, pane, opened, onOpen, cursor, onCursor, rowMenu }: DataTableProps) {
  const sorted = table.state.sorting[0];
  // Only a row with a link needs the router, so sections without one render
  // outside it.
  const router = useRouter({ warn: false });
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
      <TableBody>
        {table.getRowModel().rows.map((tr) => {
          const r = tr.original;
          const link = r.link;
          const open = () => (link ? void router?.navigate(link) : onOpen(r.key));
          return (
            <TableRow
              key={tr.id}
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
          );
        })}
      </TableBody>
    </Table>
  );
}
