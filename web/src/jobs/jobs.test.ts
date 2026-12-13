import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "@/lib/api";
import { doneNotice, NeedsYes, postJob, waitForJob, type JobOutput } from "./api";
import { commandForm } from "./command";
import { startJob, type JobHost } from "./start";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const run = (over: Partial<JobOutput> = {}): JobOutput => ({ id: 7, title: "mantik version", command: "mantik version", state: "done", started: "2026-12-12T20:00:00Z", ended: "2026-12-12T20:00:01Z", lines: [], ...over });

function host(answer = true) {
  const queryClient = new QueryClient();
  const h = {
    say: vi.fn<JobHost["say"]>(),
    confirm: vi.fn(async () => answer),
    open: vi.fn<JobHost["open"]>(),
    queryClient,
  };
  vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
  return h;
}

/** posts are the bodies of the POSTs to /api/jobs, in order. */
function posts(): unknown[] {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([path, init]) => path === "/api/jobs" && init?.method === "POST")
    .map(([, init]) => JSON.parse(String(init?.body)));
}

describe("doneNotice", () => {
  it("says what the terminal app says when a run ends", () => {
    expect(doneNotice(run({ lines: ["", "1.2.3", ""] }))).toEqual(["1.2.3", "good"]);
    expect(doneNotice(run({ lines: ["one", "two"] }))).toEqual(["mantik version is done.", "good"]);
    expect(doneNotice(run({ lines: [] }))).toEqual(["mantik version is done.", "good"]);
    expect(doneNotice(run({ state: "failed", error: "exit status 1", lines: ["working", "mantik: no such book "] }))).toEqual(["mantik version failed: no such book", "bad"]);
    expect(doneNotice(run({ state: "failed", error: "stopped", lines: [] }))).toEqual(["mantik version failed: stopped", "bad"]);
    expect(doneNotice(run({ lines: ["x".repeat(200)] }))[0]).toBe("x".repeat(159) + "…");
  });
});

describe("startJob", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("posts the request as JSON, says where the output is, opens it and reloads after the run", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => (path === "/api/jobs" ? json(run({ state: "running" }), 201) : json(run({ lines: ["1.2.3"] })))),
    );
    const h = host();
    const id = await startJob({ kind: "mantik", command: "version", arguments: "--format json" }, { open: true, reload: [["/api/services"], ["/api/home"]] }, h);
    expect(id).toBe(7);
    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(posts()).toEqual([{ kind: "mantik", command: "version", arguments: "--format json" }]);
    expect(h.say).toHaveBeenCalledWith("mantik version… Its output is in Runs.");
    expect(h.open).toHaveBeenCalledWith(7);
    await vi.waitFor(() => expect(h.say).toHaveBeenLastCalledWith("1.2.3", "good"));
    expect(vi.mocked(h.queryClient.invalidateQueries).mock.calls).toEqual([[{ queryKey: ["/api/services"] }], [{ queryKey: ["/api/home"] }]]);
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it("reads everything on screen again when it was given no keys, and does not open Output unasked", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => (path === "/api/jobs" ? json(run({ state: "running" }), 201) : json(run()))));
    const h = host();
    await startJob({ kind: "journalctl", unit: "mantik-qual-collect.service", title: "Collector log" }, {}, h);
    await vi.waitFor(() => expect(h.queryClient.invalidateQueries).toHaveBeenCalledWith());
    expect(h.open).not.toHaveBeenCalled();
  });

  it("asks the server's question before a run that can place paper orders, and sends it again with yes", async () => {
    let answered = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path !== "/api/jobs") return json(run());
        answered++;
        return answered === 1
          ? json({ error: "This command can place or cancel orders in the paper account.", code: "confirm_required", title: "Run mantik incubation?", warning: "This command can place or cancel orders in the paper account." }, 409)
          : json(run({ title: "mantik incubation", state: "running" }), 201);
      }),
    );
    const h = host(true);
    expect(await startJob({ kind: "mantik", command: "incubation", arguments: "--action run" }, {}, h)).toBe(7);
    expect(h.confirm).toHaveBeenCalledWith({ title: "Run mantik incubation?", warning: "This command can place or cancel orders in the paper account." });
    expect(posts()).toEqual([
      { kind: "mantik", command: "incubation", arguments: "--action run" },
      { kind: "mantik", command: "incubation", arguments: "--action run", confirmed: true },
    ]);
  });

  it("sends nothing more when the owner says no", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: "confirm_required", title: "Run mantik incubation?", warning: "w" }, 409)));
    const h = host(false);
    expect(await startJob({ kind: "mantik", command: "incubation" }, { open: true }, h)).toBeUndefined();
    expect(posts()).toHaveLength(1);
    expect(h.open).not.toHaveBeenCalled();
    expect(h.say).not.toHaveBeenCalled();
  });

  it("throws the server's reason for a refusal, so a form can show it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "a quote is not closed", code: "bad_arguments" }, 400)));
    const h = host();
    const err = await startJob({ kind: "mantik", command: "version", arguments: "'open" }, {}, h).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect(err).not.toBeInstanceOf(NeedsYes);
    expect((err as ServiceError).message).toBe("a quote is not closed");
    expect((err as ServiceError).code).toBe("bad_arguments");
  });

  it("says a refusal that comes after the yes, because the form has closed", async () => {
    let answered = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => (++answered === 1 ? json({ code: "confirm_required", title: "t", warning: "w" }, 409) : json({ error: "the settings file cannot be read", code: "bad_settings" }, 400))),
    );
    const h = host(true);
    expect(await startJob({ kind: "mantik", command: "incubation", settings: "x.env" }, {}, h)).toBeUndefined();
    expect(h.say).toHaveBeenCalledWith("the settings file cannot be read", "bad");
  });
});

describe("postJob and waitForJob", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("throws NeedsYes for a 409 that asks for a yes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: "confirm_required", title: "Run mantik qual-collect?", warning: "careful" }, 409)));
    await expect(postJob({ kind: "mantik", command: "qual-collect" })).rejects.toMatchObject({ title: "Run mantik qual-collect?", warning: "careful", status: 409 });
  });

  it("reads the run until it has ended", async () => {
    const states = ["running", "running", "done"];
    vi.stubGlobal("fetch", vi.fn(async () => json(run({ state: states.shift() as JobOutput["state"], lines: ["x"] }))));
    expect((await waitForJob(7, undefined, 1)).state).toBe("done");
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual(["/api/jobs/7", "/api/jobs/7", "/api/jobs/7"]);
  });
});

describe("commandForm", () => {
  const list = { commands: [], settings_file: "/home/x/.config/mantik/qual-collect.env", settings_found: true };

  it("is the terminal app's form, with the arguments focused", () => {
    const form = commandForm("version", "", list, vi.fn());
    expect(form.title).toBe("mantik version");
    expect(form.fields.map((f) => [f.label, f.value])).toEqual([
      ["Settings file (optional)", ""],
      ["Arguments", ""],
    ]);
    expect(form.fields[0].hint).toContain("The collector's own is /home/x/.config/mantik/qual-collect.env.");
    expect(form.focus).toBe(1);
  });

  it("starts with the collector's settings file when the arguments name DATABASE_URL and it exists", () => {
    expect(commandForm("incubation", "--database-env DATABASE_URL", list, vi.fn()).fields[0].value).toBe(list.settings_file);
    expect(commandForm("incubation", "--database-env DATABASE_URL", { ...list, settings_found: false }, vi.fn()).fields[0].value).toBe("");
  });

  it("starts the command with what was typed and opens Runs › Output", async () => {
    const start = vi.fn(async () => 3);
    const form = commandForm("version", "", list, start);
    await form.submit(["", "--format json"]);
    await form.submit(["~/s.env", ""]);
    expect(start.mock.calls).toEqual([
      [{ kind: "mantik", command: "version", arguments: "--format json" }, { open: true }],
      [{ kind: "mantik", command: "version", arguments: "", settings: "~/s.env" }, { open: true }],
    ]);
  });
});
