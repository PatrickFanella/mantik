// Runs › Output and Runs › All commands in the whole app: the keys x and a,
// the command form, the paper-order question and following a run.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { Job, JobOutput } from "@/jobs/api";
import { makeRouter } from "@/router";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const jobs: Job[] = [
  { id: 2, title: "mantik research", command: "mantik research --dir /x", state: "running", started: "2026-12-12T20:43:00Z" },
  { id: 1, title: "mantik version", command: "mantik version", state: "done", started: "2026-12-12T20:40:00Z", ended: "2026-12-12T20:40:01Z" },
];
const commands = {
  commands: [
    { name: "incubation", about: "Run gated strategies in the fixed capped paper pool; no qualification credit" },
    { name: "version", about: "Print the version" },
  ],
  settings_file: "/home/x/.config/mantik/qual-collect.env",
  settings_found: true,
};

type Handler = (path: string, init?: RequestInit) => Response | undefined;
let handler: Handler = () => undefined;
let outputs: Record<string, JobOutput[]> = {};

/** calls are the requests the page made, as "METHOD path body". */
const calls = () => vi.mocked(fetch).mock.calls.map(([path, init]) => `${init?.method ?? "GET"} ${path}${init?.body ? " " + String(init.body) : ""}`);

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const press = (key: string, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key });
const notice = () => screen.getByRole("status").textContent;

describe("the Runs tab", () => {
  beforeEach(() => {
    handler = () => undefined;
    outputs = {};
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        const mine = handler(path, init);
        if (mine) return mine;
        if (path === "/api/jobs") return json({ jobs });
        if (path === "/api/commands") return json(commands);
        if (path.startsWith("/api/commands/")) return json({ lines: ["Usage of version:", "  -format string"] });
        const queued = outputs[path];
        if (queued) return json(queued.length > 1 ? queued.shift() : queued[0]);
        return json({ error: "there is no such route", code: "not_found" }, 404);
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists the runs and follows an opened run's output until it ends", async () => {
    outputs["/api/jobs/2"] = [
      { ...jobs[0], lines: ["looking at AAPL"] },
      { ...jobs[0], state: "done", ended: "2026-12-12T20:44:00Z", lines: ["looking at AAPL", "wrote the note"] },
    ];
    renderAt("/runs/jobs?row=2");
    expect(await screen.findByText("mantik version")).toBeTruthy();
    const opened = within(screen.getByRole("complementary", { name: "Opened row" }));
    expect(opened.getByText("mantik research --dir /x")).toBeTruthy();
    expect((await opened.findByLabelText("Output")).textContent).toBe("looking at AAPL");
    await waitFor(() => expect(opened.getByLabelText("Output").textContent).toBe("looking at AAPL\nwrote the note"), { timeout: 3000 });
    const reads = calls().filter((c) => c === "GET /api/jobs/2").length;
    await new Promise((r) => setTimeout(r, 1300));
    expect(calls().filter((c) => c === "GET /api/jobs/2").length).toBe(reads); // an ended run is not read again
  });

  it("stops a running run after the terminal app's question", async () => {
    handler = (path, init) => (path === "/api/jobs/2/stop" && init?.method === "POST" ? json({ ...jobs[0], state: "failed", error: "stopped" }) : undefined);
    outputs["/api/jobs/2"] = [{ ...jobs[0], lines: [] }];
    renderAt("/runs/jobs?row=2");
    await screen.findByText("mantik version");
    press("x");
    const dialog = await screen.findByRole("alertdialog", { name: "Stop this run?" });
    expect(within(dialog).getByText("mantik research")).toBeTruthy();
    press("y", dialog);
    await waitFor(() => expect(calls()).toContain("POST /api/jobs/2/stop"));
  });

  it("does not offer to stop a run that has ended", async () => {
    outputs["/api/jobs/1"] = [{ ...jobs[1], lines: ["1.2.3"] }];
    renderAt("/runs/jobs?row=1");
    await screen.findByText("mantik research");
    press("x");
    expect(notice()).toBe("This run has already ended.");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls().some((c) => c.includes("/stop"))).toBe(false);
  });

  it("opens a command to its --help", async () => {
    renderAt("/runs/commands?row=version");
    const help = await screen.findByLabelText("mantik version --help");
    expect(help.textContent).toBe("Usage of version:\n  -format string");
    expect(calls()).toContain("GET /api/commands/version/help");
  });

  it("runs a command from its form and shows its output", async () => {
    handler = (path, init) => (path === "/api/jobs" && init?.method === "POST" ? json({ ...jobs[1], id: 3, state: "running" }, 201) : undefined);
    outputs["/api/jobs/3"] = [{ ...jobs[1], id: 3, lines: ["1.2.3"] }];
    const router = renderAt("/runs/commands?row=version");
    await screen.findByLabelText("mantik version --help");
    press("a");
    const form = await screen.findByRole("dialog", { name: "mantik version" });
    const settings = within(form).getByLabelText("Settings file (optional)") as HTMLInputElement;
    const args = within(form).getByLabelText("Arguments") as HTMLInputElement;
    expect(settings.value).toBe("");
    expect(within(form).getByText(/The collector's own is \/home\/x\/\.config\/mantik\/qual-collect\.env\./)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(args));
    fireEvent.change(args, { target: { value: "--format 'two words'" } });
    fireEvent.submit(args.form!);
    await waitFor(() => expect(router.state.location.href).toBe("/runs/jobs?row=3"));
    expect(calls()).toContain(`POST /api/jobs {"kind":"mantik","command":"version","arguments":"--format 'two words'"}`);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(notice()).toBe("1.2.3"));
  });

  it("keeps the form open with the server's reason when it refuses", async () => {
    handler = (path, init) => (path === "/api/jobs" && init?.method === "POST" ? json({ error: "a quote is not closed", code: "bad_arguments" }, 400) : undefined);
    renderAt("/runs/commands?row=version");
    await screen.findByLabelText("mantik version --help");
    press("a");
    const form = await screen.findByRole("dialog", { name: "mantik version" });
    const args = within(form).getByLabelText("Arguments");
    fireEvent.change(args, { target: { value: "'open" } });
    fireEvent.submit((args as HTMLInputElement).form!);
    expect((await within(form).findByRole("alert")).textContent).toBe("A quote is not closed.");
    expect(screen.getByRole("dialog", { name: "mantik version" })).toBeTruthy();
  });

  it("asks before a command that can place paper orders, and sends the yes", async () => {
    let posted = 0;
    handler = (path, init) => {
      if (path !== "/api/jobs" || init?.method !== "POST") return undefined;
      return ++posted === 1
        ? json({ error: "w", code: "confirm_required", title: "Run mantik incubation?", warning: "This command can place or cancel orders in the paper account." }, 409)
        : json({ ...jobs[1], id: 4, title: "mantik incubation", state: "running" }, 201);
    };
    outputs["/api/jobs/4"] = [{ ...jobs[1], id: 4, title: "mantik incubation", lines: [] }];
    const router = renderAt("/runs/commands?row=incubation");
    await screen.findByLabelText("mantik incubation --help");
    press("a");
    const form = await screen.findByRole("dialog", { name: "mantik incubation" });
    const args = within(form).getByLabelText("Arguments") as HTMLInputElement;
    fireEvent.change(args, { target: { value: "--action run" } });
    fireEvent.submit(args.form!);
    const ask = await screen.findByRole("alertdialog", { name: "Run mantik incubation?" });
    expect(within(ask).getByText("This command can place or cancel orders in the paper account.")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "mantik incubation" })).toBeNull();
    await act(async () => {
      press("y", ask);
    });
    await waitFor(() => expect(router.state.location.href).toBe("/runs/jobs?row=4"));
    expect(calls().filter((c) => c.startsWith("POST /api/jobs"))).toEqual([
      `POST /api/jobs {"kind":"mantik","command":"incubation","arguments":"--action run"}`,
      `POST /api/jobs {"kind":"mantik","command":"incubation","arguments":"--action run","confirmed":true}`,
    ]);
  });

  it("starts nothing when the owner says no", async () => {
    handler = (path, init) => (path === "/api/jobs" && init?.method === "POST" ? json({ code: "confirm_required", title: "Run mantik incubation?", warning: "w" }, 409) : undefined);
    renderAt("/runs/commands?row=incubation");
    await screen.findByLabelText("mantik incubation --help");
    press("a");
    const form = await screen.findByRole("dialog", { name: "mantik incubation" });
    fireEvent.submit((within(form).getByLabelText("Arguments") as HTMLInputElement).form!);
    const ask = await screen.findByRole("alertdialog", { name: "Run mantik incubation?" });
    press("n", ask);
    await waitFor(() => expect(notice()).toBe("Cancelled. Nothing was changed."));
    expect(calls().filter((c) => c.startsWith("POST"))).toHaveLength(1);
  });
});
