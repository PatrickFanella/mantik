// Stocks › Stocks. The terminal app reads the paper account, the watchlist, the
// daily-price universe, then quotes and closes for the stocks it lists, 100 at
// a time (loadStocks and tuiEnv.quotes in internal/cli). This reads the same
// routes, with the looked-up stocks from this browser tab.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { alpaca, service } from "@/api/types.gen";
import { readService, ServiceError } from "@/lib/api";
import { useLookups } from "@/lib/lookups";
import { readWatchlist } from "@/lib/watchlist";
import { ReadTable } from "./TableSection";
import { marketProblem, stockOrder, stocksPane, type StocksRead } from "./stocks";
import type { SectionProps } from "./types";

/** maxViewSymbols is alpaca.MaxViewSymbols: the most stocks one request asks for. */
const maxViewSymbols = 100;

/** heldStocks reads the paper account's positions. As the terminal app does,
 * a service without a paper account, or one whose account could not be read,
 * has none; the service being out of reach is an error. */
async function heldStocks(signal?: AbortSignal): Promise<alpaca.PaperHolding[]> {
  try {
    return (await readService<alpaca.PaperAccountStatus>("/v1/broker-account", signal)).positions ?? [];
  } catch (err) {
    if (err instanceof ServiceError && (err.status === 404 || (err.status === 502 && err.code !== "service_unreachable"))) return [];
    throw err;
  }
}

/** inParts reads one route for the symbols, 100 at a time. It keeps what the
 * parts before a failed one gave, and says why it stopped. */
async function inParts<T>(route: string, symbols: string[], take: (answer: T) => void, signal?: AbortSignal): Promise<string | undefined> {
  for (let i = 0; i < symbols.length; i += maxViewSymbols) {
    try {
      take(await readService<T>(`${route}?symbols=${symbols.slice(i, i + maxViewSymbols).join(",")}`, signal));
    } catch (err) {
      if (signal?.aborted) throw err;
      return marketProblem(err);
    }
  }
  return undefined;
}

/** readStocks reads everything the section shows. Prices that cannot be read
 * leave the rows without them and are named in problem; the account's
 * positions, the watchlist and the universe are read as the terminal app reads them. */
export async function readStocks(lookups: string[], signal?: AbortSignal): Promise<StocksRead> {
  const [held, watched, universe] = await Promise.all([
    heldStocks(signal),
    readWatchlist(signal),
    // The list is only shorter without the universe.
    readService<service.DailyUniverse>("/v1/market/daily-universe", signal).then(
      (u) => u.symbols ?? [],
      (err: unknown) => {
        if (signal?.aborted) throw err;
        return [] as string[];
      },
    ),
  ]);
  const symbols = stockOrder(held, watched, universe, lookups);
  const quotes: alpaca.StockQuote[] = [];
  const closes: Record<string, number[]> = {};
  const quoteProblem = await inParts<service.MarketQuotes>("/v1/market/quotes", symbols, (a) => quotes.push(...(a.quotes ?? [])), signal);
  const closeProblem = await inParts<service.MarketHistory>("/v1/market/history", symbols, (a) => Object.assign(closes, a.closes ?? {}), signal);
  return { held, watched, universe, lookups, quotes, closes, problem: quoteProblem ?? closeProblem };
}

const toPane = (read: StocksRead) => stocksPane(read);

export function StocksSection(props: SectionProps) {
  const lookups = useLookups();
  const query = useQuery({
    // A stock looked up since the last read is read at once.
    queryKey: ["stocks", lookups],
    queryFn: ({ signal }) => readStocks(lookups, signal),
    refetchInterval: props.everySeconds * 1000,
    retry: false,
    placeholderData: keepPreviousData,
  });
  return <ReadTable query={query} toPane={toPane} {...props} />;
}
