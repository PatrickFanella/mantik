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

/** FakeEventSource stands in for the browser's, which jsdom lacks. A test
 * sends what the server's stream would. */
class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  onerror: (() => void) | null = null;
  private listeners: Record<string, ((e: MessageEvent) => void)[]> = {};
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(name: string, fn: (e: MessageEvent) => void) {
    (this.listeners[name] ??= []).push(fn);
  }
  close() {
    this.closed = true;
  }
  emit(name: string, data: unknown) {
    act(() => this.listeners[name]?.forEach((fn) => fn(new MessageEvent(name, { data: JSON.stringify(data) }))));
  }
  fail() {
    act(() => this.onerror?.());
  }
}
const output = (from: number, lines: string[]) => ({ from, lines });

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
    FakeEventSource.all = [];
    vi.stubGlobal("EventSource", FakeEventSource);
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

  it("lists the runs and follows an opened running run's output over a stream", async () => {
    outputs["/api/jobs/2"] = [{ ...jobs[1], id: 2, state: "done", ended: "2026-12-12T20:44:00Z", lines: ["looking at AAPL", "wrote the note"] }];
    renderAt("/runs/jobs?row=2");
    expect(await screen.findByText("mantik version")).toBeTruthy();
    const opened = within(screen.getByRole("complementary", { name: "Opened row" }));
    expect(opened.getByText("mantik research --dir /x")).toBeTruthy();
    await waitFor(() => expect(FakeEventSource.all.map((e) => e.url)).toEqual(["/api/jobs/2/events"]));
    const stream = FakeEventSource.all[0];
    expect(opened.getByText("Reading…")).toBeTruthy();
    stream.emit("output", output(0, ["looking at AAPL", "wrote the no"]));
    expect(opened.getByLabelText("Output").textContent).toBe("looking at AAPL\nwrote the no");
    // The line that was still being written is sent again, whole.
    stream.emit("output", output(1, ["wrote the note", "and more"]));
    expect(opened.getByLabelText("Output").textContent).toBe("looking at AAPL\nwrote the note\nand more");
    // While the stream runs the page does not read the run's output at all.
    await new Promise((r) => setTimeout(r, 1300));
    expect(calls().filter((c) => c === "GET /api/jobs/2")).toEqual([]);
    expect(stream.closed).toBe(false);
    // The run ends: the stream says so and is closed, and once the list shows
    // the end the page reads the output once, which is the complete one.
    stream.emit("end", { ...jobs[0], state: "done" });
    expect(stream.closed).toBe(true);
    handler = (path) => (path === "/api/jobs" ? json({ jobs: [{ ...jobs[0], state: "done", ended: "2026-12-12T20:44:00Z" }, jobs[1]] }) : undefined);
    await waitFor(() => expect(opened.getByLabelText("Output").textContent).toBe("looking at AAPL\nwrote the note"), { timeout: 3000 });
    expect(calls().filter((c) => c === "GET /api/jobs/2")).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 1300));
    expect(calls().filter((c) => c === "GET /api/jobs/2")).toHaveLength(1); // an ended run is not read again
    expect(FakeEventSource.all).toHaveLength(1);
  });

  it("reads a running run's output once when the stream drops, and Reload follows it again", async () => {
    outputs["/api/jobs/2"] = [{ ...jobs[0], lines: ["looking at AAPL", "wrote the note"] }];
    renderAt("/runs/jobs?row=2");
    const opened = within(await screen.findByRole("complementary", { name: "Opened row" }));
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
    FakeEventSource.all[0].emit("output", output(0, ["looking at AAPL"]));
    FakeEventSource.all[0].fail();
    expect(FakeEventSource.all[0].closed).toBe(true);
    await waitFor(() => expect(opened.getByLabelText("Output").textContent).toBe("looking at AAPL\nwrote the note"));
    expect(opened.getByText(/The live stream ended before the run did/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1300));
    expect(calls().filter((c) => c === "GET /api/jobs/2")).toHaveLength(1); // once, not every second
    fireEvent.click(opened.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(2));
    expect(FakeEventSource.all[1].url).toBe("/api/jobs/2/events");
    expect(opened.queryByText(/The live stream ended/)).toBeNull();
    FakeEventSource.all[1].emit("output", output(0, ["looking at AAPL", "wrote the note", "and the next"]));
    expect(opened.getByLabelText("Output").textContent).toBe("looking at AAPL\nwrote the note\nand the next");
  });

  it("reads the output of a run that has ended once, with no stream", async () => {
    outputs["/api/jobs/1"] = [{ ...jobs[1], lines: ["1.2.3"] }];
    renderAt("/runs/jobs?row=1");
    const opened = within(await screen.findByRole("complementary", { name: "Opened row" }));
    expect((await opened.findByLabelText("Output")).textContent).toBe("1.2.3");
    expect(FakeEventSource.all).toHaveLength(0);
  });

  it("closes the stream when the page closes the run", async () => {
    renderAt("/runs/jobs?row=2");
    const opened = within(await screen.findByRole("complementary", { name: "Opened row" }));
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
    fireEvent.click(opened.getByRole("button", { name: "Close the row" }));
    await waitFor(() => expect(FakeEventSource.all[0].closed).toBe(true));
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
