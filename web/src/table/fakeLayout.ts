// For tests of a virtualized table. jsdom lays nothing out, so a table's
// scroller has no height, no scroll position and no scrolling, and TanStack
// Virtual would draw no row. fakeLayout gives the scroller (the element with a
// table as a child) a viewport and a scroll position it keeps, and every row a
// height, and puts the table's body where the scrolling has carried it. It
// returns what undoes all of it.
import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";

export const rowHeight = 29;
export const viewport = 290; // ten rows

const isScroller = (el: Element) => Array.from(el.children).some((c) => c.tagName === "TABLE");
const tops = new WeakMap<Element, number>();

type Target = { proto: object; name: string };
const replaced: [Target, PropertyDescriptor | undefined][] = [];

function define(proto: object, name: string, descriptor: PropertyDescriptor) {
  replaced.push([{ proto, name }, Object.getOwnPropertyDescriptor(proto, name)]);
  Object.defineProperty(proto, name, { configurable: true, ...descriptor });
}

export function fakeLayout(): () => void {
  // TanStack Virtual draws again from a layout effect, which React notes in
  // development, and a browser shows the same note.
  const error = console.error;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    if (!/flushSync was called from inside a lifecycle method|not wrapped in act/.test(String(args[0]))) error(...args);
  });
  define(Element.prototype, "scrollTop", {
    get(this: Element) {
      return tops.get(this) ?? 0;
    },
    set(this: Element, v: number) {
      tops.set(this, v);
    },
  });
  define(HTMLElement.prototype, "clientHeight", {
    get(this: HTMLElement) {
      return isScroller(this) ? viewport : 0;
    },
  });
  define(HTMLElement.prototype, "scrollHeight", {
    get(this: HTMLElement) {
      return isScroller(this) ? 100_000_000 : 0;
    },
  });
  define(HTMLElement.prototype, "offsetHeight", {
    get(this: HTMLElement) {
      return this.tagName === "TR" ? rowHeight : 0;
    },
  });
  define(Element.prototype, "getBoundingClientRect", {
    value(this: Element) {
      const scroller = this.tagName === "TBODY" ? this.parentElement?.parentElement : undefined;
      const top = scroller ? -(tops.get(scroller) ?? 0) : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
    },
  });
  // scrollTo moves the scroller as a browser would.
  define(Element.prototype, "scrollTo", {
    value(this: Element, init?: ScrollToOptions | number) {
      this.scrollTop = typeof init === "object" ? (init.top ?? 0) : 0;
      // A browser reports the scroll afterwards, not from inside scrollTo.
      queueMicrotask(() => fireEvent.scroll(this));
    },
  });
  return () => {
    for (const [{ proto, name }, d] of replaced.splice(0).reverse()) {
      if (d) Object.defineProperty(proto, name, d);
      else delete (proto as Record<string, unknown>)[name];
    }
    vi.restoreAllMocks();
  };
}
