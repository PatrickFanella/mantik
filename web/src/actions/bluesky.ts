// The Bluesky actions, copied from askBluesky, watchActions and postActions in
// internal/cli/tui_actions.go, and the words they share with internal/cli's
// bluesky_watch.go (parseSymbols, blueskyActor). Each runs `mantik
// bluesky-watch` with the terminal app's arguments through ctx.startJob.
import { stockLink } from "@/lib/stock";
import { askInvestigate } from "./investigate";
import type { WatchTarget } from "@/table/pane";
import { stockSymbol } from "./keys";
import type { Action, ActionContext } from "./types";

/** stocksHint is the terminal app's stocksHint. */
export const stocksHint = "Leave empty for any stock, or list up to 16, for example AAPL, SPY, NVDA.";

/** parseSymbols is parseSymbols in internal/cli: capitals, an optional $,
 * sorted, without repeats, at most 16. */
export function parseSymbols(text: string): string[] {
  const list = text
    .toUpperCase()
    .split(/[,; ]/)
    .filter(Boolean)
    .map((s) => ({ s, symbol: s.replace(/^\$/, "") }));
  for (const { s, symbol } of list) {
    if (!stockSymbol.test(symbol)) throw new Error(`"${s}" is not a stock symbol`);
  }
  const symbols = [...new Set(list.map((x) => x.symbol))].sort();
  if (symbols.length > 16) throw new Error("an account can be matched with at most 16 stocks");
  return symbols;
}

/** stocksArgs is stocksArgs in internal/cli: the listed stocks, or any stock
 * when the list is empty. */
export function stocksArgs(text: string): string[] {
  const list = parseSymbols(text);
  return list.length === 0 ? ["--any-stock"] : ["--symbols", list.join(",")];
}

/** blueskyActor is blueskyActor in internal/cli: a handle, an @handle, a
 * profile address or a DID, as a handle or DID. */
export function blueskyActor(text: string): string {
  let actor = text.trim();
  const at = actor.indexOf("bsky.app/profile/");
  if (at >= 0) actor = actor.slice(at + "bsky.app/profile/".length).split("/")[0];
  actor = actor.replace(/^@/, "");
  if (actor !== "" && !/[.:]/.test(actor)) actor += ".bsky.social";
  return actor;
}

/** watchArguments is what the server's argument splitter reads as the
 * terminal app's argv. The splitter works on spaces and quotes, so an account
 * with either is refused here, as bluesky-watch refuses it as a handle. */
function watchArguments(account: string, rest: string[]): string {
  if (/[\s'"]/.test(account)) throw new Error("give a Bluesky handle such as name.bsky.social");
  return ["--account", account, ...rest].join(" ");
}

type Starter = Pick<ActionContext, "startJob">;

// Accounts and Posts both read the journal; the run's end reads it again.
const reload = [["/v1/social-history"]];

function watchRun({ startJob }: Starter, title: string, command: string) {
  return startJob({ kind: "mantik", command: "bluesky-watch", arguments: command, title }, { reload });
}

/** askBluesky is the terminal app's askBluesky: the form that follows an
 * account, or changes one already followed. */
export function askBluesky({ form, startJob }: Pick<ActionContext, "form" | "startJob">, account = "", symbols: string[] = []): void {
  form({
    title: "Follow a Bluesky account",
    intro: "Mantik keeps its posts that name a listed US stock as $SYMBOL, and starts research from them. A post never places an order.",
    fields: [
      { label: "Account", hint: "A handle such as name.bsky.social, or the address of a profile.", value: account },
      { label: "Stocks", hint: stocksHint, value: symbols.join(", ") },
    ],
    submit: async ([typed, stocks]) => {
      const actor = blueskyActor(typed);
      if (actor === "") throw new Error("type the account's handle");
      const args = watchArguments(actor, [...stocksArgs(stocks), "--resume"]);
      await watchRun({ startJob }, `Following ${actor}`, args);
    },
  });
}

const watchOf = (ctx: ActionContext): WatchTarget | undefined => {
  const w = ctx.row?.detail?.watch;
  return w?.provider === "bluesky" ? w : undefined;
};

const notBluesky = () => new Error("Mantik reads only Bluesky accounts.");

// watchActions: internal/cli's watchActions.
export const watchActions: Action[] = [
  { key: "b", label: "add an account", needsRow: false, run: (ctx) => askBluesky(ctx) },
  {
    key: "e",
    label: "change its stocks",
    needsRow: true,
    run: (ctx) => {
      const w = watchOf(ctx);
      if (!w) throw notBluesky();
      ctx.form({
        title: `Stocks to look for in posts by ${w.name}`,
        fields: [{ label: "Stocks", hint: stocksHint, value: w.symbols.join(", ") }],
        submit: async ([stocks]) => {
          await watchRun(ctx, `Changing ${w.name}`, watchArguments(w.accountId, stocksArgs(stocks)));
        },
      });
    },
  },
  {
    key: "a",
    label: "look for any stock",
    needsRow: true,
    confirm: (ctx) => {
      const w = watchOf(ctx);
      if (!w) throw notBluesky();
      if (w.anyStock) throw new Error(`${w.name} already looks for any stock.`);
      return {
        title: `Look for any stock in posts by ${w.name}?`,
        warning: `Mantik will keep its posts that name any listed US stock as $SYMBOL, not only ${w.symbols.join(", ")}.`,
      };
    },
    run: async (ctx) => {
      const w = watchOf(ctx);
      if (w) await watchRun(ctx, `Changing ${w.name}`, watchArguments(w.accountId, ["--any-stock"]));
    },
  },
  {
    key: "p",
    label: "pause or resume",
    needsRow: true,
    confirm: (ctx) => {
      const w = watchOf(ctx);
      if (!w) throw notBluesky();
      return { title: `${w.enabled ? "Pause" : "Resume"} ${w.name}?`, warning: "Posts already kept stay." };
    },
    run: async (ctx) => {
      const w = watchOf(ctx);
      if (w) await watchRun(ctx, `${w.enabled ? "Pausing" : "Resuming"} ${w.name}`, watchArguments(w.accountId, [w.enabled ? "--pause" : "--resume"]));
    },
  },
];

// postActions: internal/cli's postActions.
export const postActions: Action[] = [
  {
    key: "i",
    label: "investigate its stock",
    needsRow: false,
    // The post's first stock, as the terminal app takes it.
    run: (ctx) => askInvestigate(ctx, ctx.row?.detail?.stocks?.[0] ?? ""),
  },
  {
    key: "o",
    label: "open its stock",
    needsRow: true,
    run: ({ row, go }) => {
      const symbol = row?.detail?.stocks?.[0];
      if (symbol) go(stockLink(symbol).params);
    },
  },
];
