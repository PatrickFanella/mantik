// askCommand is the terminal app's askCommand (internal/cli/tui_actions.go): a
// form that runs any Mantik command with typed arguments and, if wanted, a
// settings file. Runs › All commands opens it on `a`; Runs › Start a run can
// open it with arguments already written.
import type { ActionContext, Form } from "@/actions/types";
import { readService } from "@/lib/api";
import type { CommandList } from "@/sections/runs";

/** commandForm builds the form. The settings file starts as the collector's
 * when the arguments name DATABASE_URL and the file exists, as
 * commands.DefaultSettings does; the form shows its path, never its values. */
export function commandForm(name: string, args: string, list: CommandList, startJob: ActionContext["startJob"]): Form {
  const settings = args.includes("DATABASE_URL") && list.settings_found ? list.settings_file : "";
  return {
    title: `mantik ${name}`,
    intro: "This runs the command as if you typed it. Its options are listed in Runs, All commands.",
    fields: [
      {
        label: "Settings file (optional)",
        hint: `A file of NAME=value lines the command can use, for example DATABASE_URL. The collector's own is ${list.settings_file}.`,
        value: settings,
      },
      { label: "Arguments", hint: "For example: --format json", value: args },
    ],
    focus: 1,
    submit: async ([file, typed]) => {
      // The server splits the arguments, asks for a yes before a command that
      // can place paper orders, and reads the settings file itself.
      await startJob({ kind: "mantik", command: name, arguments: typed, ...(file ? { settings: file } : {}) }, { open: true });
    },
  };
}

/** askCommand reads the command list for the settings file's path, then
 * shows the form. */
export async function askCommand(ctx: Pick<ActionContext, "form" | "startJob">, name: string, args = ""): Promise<void> {
  const list = await readService<CommandList>("/api/commands");
  ctx.form(commandForm(name, args, list, ctx.startJob));
}
