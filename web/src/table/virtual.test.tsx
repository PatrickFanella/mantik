// A table with more than virtualFrom rows draws only the rows in view.
// jsdom lays nothing out, so fakeLayout gives rows a height and the scroller a
// viewport that scrolls.
import { useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tableView, type TableView } from "@/layout/search";
import { DataTable, useDataTable, virtualFrom, visibleRows } from "./DataTable";
import { fakeLayout, rowHeight, viewport } from "./fakeLayout";
import type { Pane } from "./pane";

function makePane(n: number): Pane {
  return {
    columns: [
      { id: "stock", title: "Stock", width: 7 },
      { id: "close", title: "Close", width: 10, right: true },
    ],
    rows: Array.from({ length: n }, (_, i) => {
      const symbol = `S${String(i).padStart(5, "0")}`;
      return { key: `id-${i}`, cells: [{ text: symbol }, { text: (i + 0.5).toFixed(2), num: i + 0.5 }] };
    }),
    empty: "None.",
  };
}

function Harness({ pane, cursor, initial = {} }: { pane: Pane; cursor?: string; initial?: TableView }) {
  const [view, setView] = useState<TableView>(initial);
  const change = (patch: Partial<TableView>) => setView((v) => tableView({ ...v, ...patch }));
  const table = useDataTable(pane, view, change);
  const list = useRef<HTMLDivElement>(null);
  return (
    <>
      <input aria-label="Filter rows" value={view.q ?? ""} onChange={(e) => change({ q: e.target.value || undefined })} />
      <output data-testid="count">{visibleRows(table).length}</output>
      <div ref={list} data-testid="list" style={{ height: viewport, overflow: "auto" }}>
        <DataTable table={table} pane={pane} scroller={list} onOpen={() => {}} cursor={cursor} />
      </div>
    </>
  );
}

const settle = () => act(async () => {});
const drawn = () => Array.from(document.querySelectorAll<HTMLElement>("tbody tr[data-key]")).map((r) => r.dataset.key as string);
const index = (key: string | undefined) => Number(key?.slice(3));
/** spacers are the heights of the rows left out above and below. */
const spacers = () =>
  Array.from(document.querySelectorAll<HTMLElement>("tbody tr[aria-hidden]")).map((r) => parseInt(r.style.height, 10));

let restore: () => void;
beforeEach(() => {
  restore = fakeLayout();
});
afterEach(() => {
  cleanup();
  restore();
});

describe("a long table", () => {
  it("draws every row up to virtualFrom, and only the rows in view above it", () => {
    render(<Harness pane={makePane(virtualFrom)} />);
    expect(drawn()).toHaveLength(virtualFrom);
    expect(spacers()).toEqual([]);
    cleanup();
    render(<Harness pane={makePane(virtualFrom + 1)} />);
    expect(drawn().length).toBeLessThan(40);
    expect(drawn()[0]).toBe("id-0");
  });

  it("keeps the scroll height of 13,000 rows with a spacer under the rows it draws", () => {
    render(<Harness pane={makePane(13_000)} />);
    const keys = drawn();
    expect(keys.length).toBeLessThan(40);
    const [after] = spacers();
    expect(keys.length * rowHeight + after).toBe(13_000 * rowHeight);
  });

  it("draws the rows where the scroller is, with spacers on both sides", () => {
    render(<Harness pane={makePane(13_000)} />);
    const list = screen.getByTestId("list");
    act(() => {
      list.scrollTop = 5000 * rowHeight;
      fireEvent.scroll(list);
    });
    const keys = drawn();
    expect(keys.length).toBeLessThan(40);
    expect(index(keys[0])).toBeLessThanOrEqual(5000);
    expect(index(keys[keys.length - 1])).toBeGreaterThanOrEqual(5009);
    const [before, after] = spacers();
    expect(before + keys.length * rowHeight + after).toBe(13_000 * rowHeight);
    expect(before).toBe(index(keys[0]) * rowHeight);
  });

  it("scrolls the cursor row into view, and focuses it when it is drawn", async () => {
    const pane = makePane(13_000);
    const { rerender } = render(<Harness pane={pane} cursor="id-0" />);
    rerender(<Harness pane={pane} cursor="id-6000" />);
    await settle();
    const list = screen.getByTestId("list");
    expect(list.scrollTop).toBeGreaterThan(5900 * rowHeight);
    expect(list.scrollTop).toBeLessThanOrEqual(6000 * rowHeight);
    expect(drawn()).toContain("id-6000");
    expect((document.activeElement as HTMLElement).dataset.key).toBe("id-6000");
    // Back up, a step at a time as j and k do: the row above the view scrolls in.
    rerender(<Harness pane={pane} cursor="id-5999" />);
    await settle();
    expect(drawn()).toContain("id-5999");
    expect(list.scrollTop).toBeLessThanOrEqual(5999 * rowHeight);
    rerender(<Harness pane={pane} cursor="id-12999" />);
    await settle();
    expect(drawn()).toContain("id-12999");
    expect(list.scrollTop).toBeGreaterThan(12_900 * rowHeight);
  });

  it("keeps the rows in view where they belong when the cursor row is scrolled away", async () => {
    const pane = makePane(13_000);
    const { rerender } = render(<Harness pane={pane} cursor="id-0" />);
    rerender(<Harness pane={pane} cursor="id-10" />);
    await settle();
    const list = screen.getByTestId("list");
    act(() => {
      list.scrollTop = 5000 * rowHeight;
      fireEvent.scroll(list);
    });
    const keys = drawn();
    // The cursor row is still drawn, so it keeps the focus, but the rows in
    // view stay at their own height: a spacer fills the gap between them.
    expect(keys[0]).toBe("id-10");
    const near = keys.slice(1);
    expect(index(near[0])).toBeLessThanOrEqual(5000);
    expect(index(near[near.length - 1])).toBeGreaterThanOrEqual(5009);
    const [before, gap, after] = spacers();
    expect(before).toBe(10 * rowHeight);
    expect(before + rowHeight + gap).toBe(index(near[0]) * rowHeight);
    expect(before + gap + keys.length * rowHeight + after).toBe(13_000 * rowHeight);
  });

  it("does not scroll for a cursor row already in view", () => {
    const pane = makePane(1000);
    const { rerender } = render(<Harness pane={pane} cursor="id-0" />);
    const list = screen.getByTestId("list");
    rerender(<Harness pane={pane} cursor="id-3" />);
    expect(list.scrollTop).toBe(0);
  });

  it("keeps drawing the cursor row when the reader scrolls far from it", () => {
    render(<Harness pane={makePane(13_000)} cursor="id-3" />);
    const list = screen.getByTestId("list");
    act(() => {
      list.scrollTop = 8000 * rowHeight;
      fireEvent.scroll(list);
    });
    expect(drawn()).toContain("id-3");
    expect(drawn()).toContain("id-8000");
  });

  it("opens a drawn row on a click, as a short table does", () => {
    const opened = vi.fn();
    const pane = makePane(1000);
    function Opens() {
      const table = useDataTable(pane, {}, () => {});
      const list = useRef<HTMLDivElement>(null);
      return (
        <div ref={list} data-testid="list">
          <DataTable table={table} pane={pane} scroller={list} onOpen={opened} />
        </div>
      );
    }
    render(<Opens />);
    fireEvent.click(document.querySelector("tr[data-key='id-2']") as HTMLElement);
    expect(opened).toHaveBeenCalledWith("id-2");
  });
});

describe("filtering a long table", () => {
  // The terminal app's filter reads every word in every row. At 13,000 rows
  // that takes about 20 ms here. A typed letter should answer within 100 ms, so
  // that is the budget for the typical one; the slowest, which includes the
  // first, cold one, may take a loaded machine longer.
  const budget = 100;
  const worst = 500;

  it("filters 13,000 rows by symbol within the time budget", () => {
    render(<Harness pane={makePane(13_000)} />);
    expect(screen.getByTestId("count").textContent).toBe("13000");
    const filter = screen.getByLabelText("Filter rows");
    const times: number[] = [];
    for (const [typed, count] of [["S0", 10_000], ["S01", 1000], ["S012", 100], ["S0123", 10], ["S01234", 1], ["", 13_000]] as const) {
      const start = performance.now();
      fireEvent.change(filter, { target: { value: typed } });
      times.push(performance.now() - start);
      expect(screen.getByTestId("count").textContent).toBe(String(count));
      // A short result is drawn whole; a long one, a window of it.
      if (count > virtualFrom) expect(drawn().length).toBeLessThan(40);
      else expect(drawn()).toHaveLength(count);
    }
    const sorted = [...times].sort((a, b) => a - b);
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(budget);
    expect(sorted[sorted.length - 1]).toBeLessThan(worst);
  });

  it("sorts 13,000 rows within the time budget", () => {
    render(<Harness pane={makePane(13_000)} />);
    const start = performance.now();
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
    expect(performance.now() - start).toBeLessThan(worst);
    expect(drawn()[0]).toBe("id-12999");
  });
});
