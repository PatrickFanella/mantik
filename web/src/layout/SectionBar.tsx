import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import type { TabInfo } from "./tabs";

/** SectionBar lists a tab's sections. current is the open one; the stock page has none.
 * The paper book is chosen once for the Portfolio tab, as in the terminal app:
 * the section links carry it, so Paper book, Fills and Deposits agree. */
export function SectionBar({ tab, current, book }: { tab: TabInfo; current?: string; book?: string }) {
  const activeSection = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeSection.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab.id, current]);
  return (
    <nav aria-label={`${tab.title} sections`} className="flex overflow-x-auto border-b px-1 [scrollbar-width:none]">
      {tab.sections.map((s) => {
        const active = s.id === current;
        return (
          <Link
            key={s.id}
            ref={active ? activeSection : undefined}
            to="/$tab/$section"
            params={{ tab: tab.id, section: s.id }}
            search={tab.id === "portfolio" && book ? { book } : undefined}
            aria-current={active ? "page" : undefined}
            className={cn(
              "px-2.5 py-1.5 whitespace-nowrap text-muted-foreground hover:text-foreground",
              active && "font-semibold text-tone-title underline decoration-2 underline-offset-[0.4rem] hover:text-tone-title",
            )}
          >
            {s.title}
          </Link>
        );
      })}
    </nav>
  );
}
