// The runs of Runs › Start a run, copied from tuiRuns in internal/cli/
// tui_actions.go: the same titles, descriptions and order, and for each the
// same command or the same form. TestWebRunsFixture writes the terminal app's
// titles and descriptions to web/src/sections/testdata/runs.json, and
// runs.test.ts expects these to match.
import { askCommand } from "@/jobs/command";
import { readService, ServiceError } from "@/lib/api";
import { askInvestigate } from "./investigate";
import type { Action, ActionContext } from "./types";

/** FindAction looks up another section's action by "tab/section" and key. */
export type FindAction = (section: string, key: string) => Action | undefined;

export interface Run {
  title: string;
  about: string;
  /** start does what the terminal app's start does: runs the command or opens
   * its form. */
  start: (ctx: ActionContext, find: FindAction) => void | Promise<void>;
}

// What a run changes is read again when it ends, as the terminal app reloads
// the open section and Home.
const notes = [["/api/investigations"], ["/api/home"]];
const briefs = [["/api/briefs"], ["/api/home"]];

/** theKey runs the key of another section's action: the terminal app's run
 * and that key share one function. The other action is built in its own
 * issue, and until then this says so. */
function theKey(section: string, key: string): Run["start"] {
  return (ctx, find) => {
    const action = find(section, key);
    if (!action || !ctx.perform) ctx.say("The web app cannot do this yet. Use the terminal app.", "warn");
    else ctx.perform(action);
  };
}

/** command opens the command form with the arguments written, as the terminal
 * app's askCommand does. */
const command =
  (name: string, args: string): Run["start"] =>
  (ctx) =>
    askCommand(ctx, name, args);

// The research desk and the model analyst keep their calls in the journal
// the terminal app names; "~/" is the home directory when the server splits
// the arguments.
const journal = "~/.local/state/mantik/model-journal";

export const runs: Run[] = [
  {
    title: "Investigate a stock",
    about: "Collects prices, news, corporate actions and posts about one stock, and has a model write them up as a private note.",
    start: (ctx) => askInvestigate(ctx),
  },
  {
    title: "Research what is due",
    about: "Investigates up to two stocks that your followed accounts posted about, or that you hold, watch or follow.",
    start: async (ctx) => {
      await ctx.startJob({ kind: "research" }, { reload: notes });
    },
  },
  {
    title: "Follow a Bluesky account",
    about: "Keeps its posts that name a stock, and starts research from them.",
    start: theKey("social/accounts", "b"),
  },
  {
    title: "Run the collector now",
    about: "Takes one set of prices for the open trading window, as the timer does every weekday.",
    start: theKey("trading/collector", "a"),
  },
  {
    title: "Write today's brief",
    about: "Writes the paper book's daily report and keeps it in Mantik's private files.",
    start: async (ctx) => {
      try {
        await ctx.startJob({ kind: "daily-brief" }, { reload: briefs });
      } catch (e) {
        // The terminal app warns, in amber, that there is no paper book.
        if (e instanceof ServiceError && e.code === "no_book") ctx.say(e.message, "warn");
        else throw e;
      }
    },
  },
  {
    title: "Test a registered strategy idea",
    about: "Runs the one allowed test of a registered research question. It needs a run input file.",
    start: command("programme", "--action run --database-env DATABASE_URL --input "),
  },
  {
    title: "Show the registered strategy ideas",
    about: "Lists every registered research question with its sources and rules.",
    start: async (ctx) => {
      await ctx.startJob({ kind: "mantik", command: "programme", title: "Registered strategy ideas" });
    },
  },
  {
    title: "Show a strategy test",
    about: "Prints one strategy test with all its checks.",
    start: command("strategy-gate", "--action show --database-env DATABASE_URL --id "),
  },
  {
    title: "Show the paper trading run",
    about: "Prints the paper book's strategies, positions and orders from the database.",
    start: async (ctx) => {
      // The book Home shows, as the terminal app's bookID is; none gives an
      // empty --id, which the form leaves for the owner to fill in.
      const home = await readService<{ book_id?: string }>("/api/home").catch(() => undefined);
      await askCommand(ctx, "incubation", `--action show --database-env DATABASE_URL --id ${home?.book_id ?? ""}`);
    },
  },
  {
    title: "Run the research desk",
    about: "Has several models argue about an idea in a declaration file you reviewed.",
    start: command("research-desk", `--action run --database-env DATABASE_URL --id ID --input FILE --input-sha256 HASH --journal ${journal}`),
  },
  {
    title: "Run the model analyst",
    about: "Has a model propose advisory targets from an input file you reviewed.",
    start: command("model-analyst", `--action run --database-env DATABASE_URL --id ID --input FILE --input-sha256 HASH --journal ${journal}`),
  },
  {
    title: "Run any other command",
    about: "Every Mantik command, with its options beside it.",
    start: (ctx) => ctx.go({ tab: "runs", section: "commands" }),
  },
];
