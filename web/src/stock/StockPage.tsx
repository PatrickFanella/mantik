// /stocks/<SYMBOL>: one stock as the terminal app's stock page shows it
// (loadStock in internal/cli/tui_stocks.go), from GET /v1/market/stocks/{symbol}.
import { lazy, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { service } from "@/api/types.gen";
import { ActionMenu } from "@/actions/ActionMenu";
import { useActions } from "@/actions/ActionsProvider";
import { Button } from "@/components/ui/button";
import { useServiceRead } from "@/lib/api";
import { lookUp } from "@/lib/lookups";
import { cn } from "@/lib/utils";
import { SectionBar } from "@/layout/SectionBar";
import { findSection } from "@/layout/tabs";
import { ReadStatus } from "@/sections/ReadStatus";
import { isSymbol, malformedSymbol, stockEverySeconds, stockProblem, stockView, type StockView } from "./view";

// Lightweight Charts is only needed here, so it loads with the first stock
// page instead of with the app.
const PriceChart = lazy(() => import("./PriceChart").then((m) => ({ default: m.PriceChart })));

const toneClass = { none: "", dim: "text-tone-dim", good: "text-tone-good", bad: "text-tone-bad", warn: "text-tone-warn" };

/** StockPage is the page for one symbol, inside the Stocks tab. */
export function StockPage({ symbol }: { symbol: string }) {
  const stocks = findSection("stocks", "stocks")!.tab;
  const { actions, select } = useActions();
  // The page is a row of its own for the stock actions, and the stock is
  // listed in Stocks › Stocks for this session, as the terminal app's
  // openStock does.
  const row = useMemo(() => ({ key: symbol, cells: [], detail: { title: symbol, parts: [], stock: symbol } }), [symbol]);
  useEffect(() => {
    if (!isSymbol(symbol)) return;
    lookUp(symbol);
    select(row);
    return () => select(undefined);
  }, [symbol, row, select]);
  return (
    <>
      <SectionBar tab={stocks} />
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center justify-between gap-2">
            <Link to="/$tab/$section" params={{ tab: "stocks", section: "stocks" }} className="text-xs text-tone-dim hover:text-foreground">
              ← Stocks
            </Link>
            {isSymbol(symbol) && <ActionMenu actions={actions} row={row} label={`Actions for ${symbol}`} text="Actions" />}
          </div>
          {isSymbol(symbol) ? <ReadStock symbol={symbol} /> : <Problem text={malformedSymbol(symbol)} />}
        </div>
      </div>
    </>
  );
}

function Problem({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div role="alert" className="mt-3 space-y-2">
      <p className="text-tone-bad">{text}</p>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

function ReadStock({ symbol }: { symbol: string }) {
  const query = useServiceRead<service.MarketStock>(`/v1/market/stocks/${symbol}`, stockEverySeconds);
  const view = useMemo(() => (query.data === undefined ? undefined : stockView(query.data, new Date(query.dataUpdatedAt))), [query.data, query.dataUpdatedAt]);
  if (!view) {
    if (query.error) return <Problem text={stockProblem(query.error, symbol)} retry={() => void query.refetch()} />;
    return <p className="mt-3 text-tone-dim">Reading…</p>;
  }
  return (
    <>
      <ReadStatus className="mt-1" everySeconds={stockEverySeconds} read={{ hasData: true, dataUpdatedAt: query.dataUpdatedAt, error: query.error }} />
      <StockBody view={view} />
    </>
  );
}

function StockBody({ view }: { view: StockView }) {
  return (
    <article aria-label={view.symbol} className="mt-2">
      <h2 className="text-lg font-semibold text-tone-title [overflow-wrap:anywhere]">
        {view.symbol}
        {view.name && <span className="ml-3 font-normal text-foreground">{view.name}</span>}
      </h2>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
        <span className="text-xl font-semibold tabular-nums">{view.price}</span>
        <span className={cn("tabular-nums", toneClass[view.moveTone])}>{view.move}</span>
        <span className="text-tone-dim">{view.about}</span>
      </p>
      {view.delayedNote && <p className="mt-1 text-tone-warn">{view.delayedNote}</p>}
      {view.chart && (
        <Suspense fallback={<div className="my-3 h-72" />}>
          <PriceChart symbol={view.symbol} chart={view.chart} />
        </Suspense>
      )}
      <Block heading="Numbers">
        <dl className="grid grid-cols-[minmax(7rem,12rem)_1fr] gap-x-3 gap-y-px">
          {view.facts.map(([label, text]) => (
            <div key={label} className="contents">
              <dt className="text-tone-dim">{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Block>
      {view.news.length > 0 && (
        <Block heading="News">
          <Dated lines={view.news} />
        </Block>
      )}
      {view.events.length > 0 && (
        <Block heading="Splits, dividends and other changes">
          <Dated lines={view.events} />
        </Block>
      )}
      <p className="mt-4">
        <Link to="/$tab/$section" params={{ tab: "records", section: "list" }} search={{ path: `/v1/theory-records/stocks/${view.symbol}` }} className="underline underline-offset-2">
          Theories tried on {view.symbol}
        </Link>
      </p>
      {view.unavailable.map((text) => (
        <p key={text} role="status" className="mt-3 text-tone-warn">
          {text}
        </p>
      ))}
    </article>
  );
}

function Block({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section aria-label={heading} className="mt-4">
      <h3 className="mb-1 font-semibold text-tone-title">{heading}</h3>
      {children}
    </section>
  );
}

function Dated({ lines }: { lines: { when: string; text: string }[] }) {
  return (
    <ul className="space-y-1">
      {lines.map((l, i) => (
        <li key={i} className="grid grid-cols-[7rem_1fr] gap-x-3 sm:grid-cols-[8.5rem_1fr]">
          <span className="text-tone-dim">{l.when}</span>
          <span className="[overflow-wrap:anywhere]">{l.text}</span>
        </li>
      ))}
    </ul>
  );
}
