// The terminal app's askInvestigate and askInvestigateAbout
// (internal/cli/tui_actions.go): a form for a stock, an optional question and
// who writes it up, which starts `mantik investigate`. The server builds the
// command's arguments (internal/web/runs.go), so the browser sends only the
// three answers.
import { oneStock } from "./keys";
import type { ActionContext } from "./types";

const maxQuestion = 500; // bytes, as the terminal app and `mantik investigate` count

/** writers are the choices of "Written up by", as the terminal app lists them. */
const writers = ["claude", "codex", "nobody"];

/** askInvestigate shows the form, with the stock and question already filled
 * in when it has them. Submitting starts the run and says where the note will
 * be. A refusal by the server stays in the form. */
export function askInvestigate(ctx: Pick<ActionContext, "form" | "startJob" | "say">, symbol = "", question = ""): void {
  ctx.form({
    title: "Investigate a stock",
    intro:
      "Mantik collects its prices, news, corporate actions and posts, and a model can write them up. The result is a private note. It is not trading advice and cannot place an order.",
    fields: [
      { label: "Stock", hint: "Its symbol, for example AAPL.", value: symbol },
      { label: "Question (optional)", hint: "What you want to know, for example: why did it fall this week?", value: question },
      {
        label: "Written up by",
        hint: `This uses your own subscription. "nobody" collects the facts only. A write-up counts against the 40 model calls a day, counted in UTC.`,
        options: writers,
        value: "claude",
      },
    ],
    submit: async ([stock, text, writer]) => {
      const read = oneStock(stock);
      if ("error" in read) throw new Error(read.error);
      if (new TextEncoder().encode(text).length > maxQuestion) throw new Error("the question is too long");
      const id = await ctx.startJob(
        { kind: "investigate", symbol: read.symbol, ...(text ? { question: text } : {}), writer: writer === "nobody" ? "none" : (writer as "claude" | "codex") },
        { reload: [["/api/investigations"], ["/api/home"]] },
      );
      if (id !== undefined) ctx.say(`Investigating ${read.symbol}… The note will be in Research, Investigations.`);
    },
  });
}
