// Keeps the reader's place in a table that is read again every few seconds.
// New rows can arrive above the ones the reader is looking at (Activity lists
// the newest first), and the rows they are reading must not move.
//
// The hook remembers the first row in view and where it sat. After the next
// answer is drawn it scrolls by however far that row moved. A reader at the
// top of the table is not held back: the new rows appear there. The browser's
// own scroll anchoring is off on the scroller (overflow-anchor: none), so it
// does not move the table a second time, and Safari, which has none, behaves
// the same.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

interface Anchor {
  key: string;
  /** top is the row's distance from the scroller's top edge. */
  top: number;
}

// firstInView finds the first row that ends below the sticky header. Rows
// are in order, so a binary search finds it.
function firstInView(scroller: HTMLElement): Anchor | undefined {
  const rows = scroller.querySelector("tbody")?.rows;
  if (!rows || rows.length === 0) return undefined;
  const top = scroller.getBoundingClientRect().top;
  const edge = top + (scroller.querySelector("thead")?.getBoundingClientRect().height ?? 0);
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].getBoundingClientRect().bottom > edge) hi = mid;
    else lo = mid + 1;
  }
  const key = rows[lo].dataset.key;
  return key === undefined ? undefined : { key, top: rows[lo].getBoundingClientRect().top - top };
}

function scrollBack(scroller: HTMLElement, anchor: Anchor) {
  const rows = scroller.querySelector("tbody")?.rows;
  if (!rows) return;
  for (const row of Array.from(rows)) {
    if (row.dataset.key !== anchor.key) continue;
    const moved = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.top;
    if (moved !== 0) scroller.scrollTop += moved;
    return;
  }
}

/** useKeepPlace holds the scroller's view still when data, the answer drawn
 * in it, is replaced by one with rows above the reader's place. */
export function useKeepPlace(scroller: RefObject<HTMLElement | null>, data: unknown) {
  const anchor = useRef<Anchor | undefined>(undefined);
  const drawn = useRef(data);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const remember = () => {
      anchor.current = el.scrollTop > 0 ? firstInView(el) : undefined;
    };
    el.addEventListener("scroll", remember, { passive: true });
    return () => el.removeEventListener("scroll", remember);
  }, [scroller]);

  // After every draw: put the reader back if the data changed, then note
  // where they are now.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (drawn.current !== data) {
      drawn.current = data;
      if (anchor.current && el.scrollTop > 0) scrollBack(el, anchor.current);
    }
    anchor.current = el.scrollTop > 0 ? firstInView(el) : undefined;
  });
}
