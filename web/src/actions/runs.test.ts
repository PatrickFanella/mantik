// The runs of Runs › Start a run: the same list as the terminal app's tuiRuns,
// and for each the same command or form.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "@/lib/api";
import fixture from "@/sections/testdata/runs.json";
import { runs } from "./runs";
import type { Action, ActionContext, Form } from "./types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ctx = (parts: Partial<ActionContext> = {}): ActionContext => ({ say: vi.fn(), go: vi.fn(), ask: vi.fn(), form: vi.fn(), openRecords: vi.fn(), startJob: vi.fn(async () => 1), ...parts });
const run = (title: string) => runs.find((r) => r.title === title)!;
const noAction = () => undefined;

/** serve answers the two reads a form can make. */
function serve(home: unknown = { book_id: "book-1" }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/api/commands") return json({ commands: [], settings_file: "/home/x/.config/mantik/qual-collect.env", settings_found: true });
      if (path === "/api/home") return home ? json(home) : json({ error: "down" }, 502);
      return json({ error: "not here" }, 404);
    }),
  );
}
afterEach(() => vi.unstubAllGlobals());

const opened = (c: ActionContext) => vi.mocked(c.form).mock.calls[0][0] as Form;

describe("the runs", () => {
  it("are the terminal app's, with its titles and descriptions, in its order", () => {
    expect(runs.map((r) => ({ title: r.title, about: r.about }))).toEqual(fixture);
  });

  it("start the commands the terminal app starts", async () => {
    const c = ctx();
    await run("Research what is due").start(c, noAction);
    expect(c.startJob).toHaveBeenLastCalledWith({ kind: "research" }, { reload: [["/api/investigations"], ["/api/home"]] });
    await run("Show the registered strategy ideas").start(c, noAction);
    expect(c.startJob).toHaveBeenLastCalledWith({ kind: "mantik", command: "programme", title: "Registered strategy ideas" });
    await run("Write today's brief").start(c, noAction);
    expect(c.startJob).toHaveBeenLastCalledWith({ kind: "daily-brief" }, { reload: [["/api/briefs"], ["/api/home"]] });
  });

  it("opens the terminal app's forms with its arguments written", async () => {
    serve();
    const expected: [string, string, string][] = [
      ["Test a registered strategy idea", "programme", "--action run --database-env DATABASE_URL --input "],
      ["Show a strategy test", "strategy-gate", "--action show --database-env DATABASE_URL --id "],
      ["Show the paper trading run", "incubation", "--action show --database-env DATABASE_URL --id book-1"],
      ["Run the research desk", "research-desk", "--action run --database-env DATABASE_URL --id ID --input FILE --input-sha256 HASH --journal ~/.local/state/mantik/model-journal"],
      ["Run the model analyst", "model-analyst", "--action run --database-env DATABASE_URL --id ID --input FILE --input-sha256 HASH --journal ~/.local/state/mantik/model-journal"],
    ];
    for (const [title, command, args] of expected) {
      const c = ctx();
      await run(title).start(c, noAction);
      const form = opened(c);
      expect([title, form.title, form.fields[1].value]).toEqual([title, `mantik ${command}`, args]);
      // A command that names DATABASE_URL starts with the collector's settings file.
      expect(form.fields[0].value).toBe("/home/x/.config/mantik/qual-collect.env");
    }
  });

  it("leaves the book empty when Home cannot name one", async () => {
    serve(null);
    const c = ctx();
    await run("Show the paper trading run").start(c, noAction);
    expect(opened(c).fields[1].value).toBe("--action show --database-env DATABASE_URL --id ");
  });

  it("opens the investigation form, and Runs › All commands", async () => {
    const c = ctx();
    await run("Investigate a stock").start(c, noAction);
    expect(opened(c).title).toBe("Investigate a stock");
    await run("Run any other command").start(c, noAction);
    expect(c.go).toHaveBeenCalledWith({ tab: "runs", section: "commands" });
  });

  it("warns, in amber, that there is no paper book instead of starting a brief", async () => {
    const c = ctx({ startJob: vi.fn(async () => Promise.reject(new ServiceError("There is no paper book yet.", 400, "no_book", "There is no paper book yet."))) });
    await run("Write today's brief").start(c, noAction);
    expect(c.say).toHaveBeenCalledWith("There is no paper book yet.", "warn");
    // Any other refusal reaches the key handler, which says it in red.
    const bad = ctx({ startJob: vi.fn(async () => Promise.reject(new ServiceError("the service cannot be reached", 502, "host_unreadable"))) });
    await expect(run("Write today's brief").start(bad, noAction)).rejects.toThrow("the service cannot be reached");
  });

  it("run another section's key as that key, once it exists", async () => {
    const bluesky: Action = { key: "b", label: "add an account", needsRow: false, run: () => {} };
    const collector: Action = { key: "a", label: "run it now", needsRow: false, run: () => {} };
    const found: Record<string, Action> = { "social/accounts b": bluesky, "trading/collector a": collector };
    const find = (section: string, key: string) => found[`${section} ${key}`];
    const c = ctx({ perform: vi.fn() });
    await run("Follow a Bluesky account").start(c, find);
    await run("Run the collector now").start(c, find);
    expect(vi.mocked(c.perform!).mock.calls).toEqual([[bluesky], [collector]]);

    const missing = ctx({ perform: vi.fn() });
    await run("Follow a Bluesky account").start(missing, noAction);
    expect(missing.perform).not.toHaveBeenCalled();
    expect(missing.say).toHaveBeenCalledWith("The web app cannot do this yet. Use the terminal app.", "warn");
  });
});
