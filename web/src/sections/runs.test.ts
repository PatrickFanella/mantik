import { describe, expect, it } from "vitest";
import expected from "./testdata/jobs-rows.json";
import jobs from "./testdata/jobs.json";
import { commandsPane, goDuration, jobsPane, runState, type JobList } from "./runs";

const list = jobs as JobList;
const now = new Date(expected.now);

describe("jobsPane", () => {
  it("gives the terminal app's rows, order, states, tones and run times", () => {
    // Start times are left out, because each side writes them in its own zone.
    const rows = jobsPane(list, now).rows.map((r) => ({
      key: r.key,
      cells: r.cells.map((c, i) => ({ text: i === 0 ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })),
    }));
    expect(rows).toEqual(expected.rows);
  });

  it("has the terminal app's columns, with Took the one a phone hides", () => {
    const pane = jobsPane({ jobs: [] }, now);
    expect(pane.columns.map((c) => c.title)).toEqual(["Started", "Run", "State", "Took"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["took"]);
    expect(pane.empty).toBe("Nothing has been started from the web app yet.");
  });

  it("opens a run to its command, why it failed and its output, followed", () => {
    const failed = jobsPane(list, now).rows.find((r) => r.key === "3")!;
    expect(failed.detail?.title).toBe("mantik incubation");
    expect(failed.detail?.parts).toEqual([
      {
        lines: [
          { kind: "meta", text: "mantik incubation --action run" },
          { kind: "text", text: "Failed: exit status 1" },
        ],
      },
    ]);
    expect(failed.detail?.log).toEqual({ heading: "Output", path: "/api/jobs/3", follow: true, empty: "It has printed nothing." });
    expect(runState(failed)).toBe("failed");
    // Only a run that is running has a stream to follow.
    const running = jobsPane(list, now).rows[0];
    expect(running.detail?.log).toEqual({ heading: "Output", path: `/api/jobs/${running.key}`, stream: `/api/jobs/${running.key}/events`, follow: true, empty: "It has printed nothing." });
    expect(runState(jobsPane(list, now).rows[0])).toBe("running");
    expect(runState(undefined)).toBeUndefined();
  });
});

describe("goDuration", () => {
  it("writes whole seconds as Go's Duration.String does", () => {
    const cases: [number, string][] = [
      [0, "0s"],
      [0.4, "0s"],
      [59.9, "59s"],
      [60, "1m0s"],
      [75.25, "1m15s"],
      [3723.6, "1h2m3s"],
      [7200, "2h0m0s"],
      [-5.5, "-5s"],
    ];
    for (const [seconds, text] of cases) expect(goDuration(seconds)).toBe(text);
  });
});

describe("commandsPane", () => {
  it("lists each command with what it does, and opens it to its --help", () => {
    const pane = commandsPane({ commands: [{ name: "bars-backfill", about: "Retain daily\tprice history" }], settings_file: "/home/x/.config/mantik/qual-collect.env", settings_found: false });
    expect(pane.columns.map((c) => c.title)).toEqual(["Command", "What it does"]);
    expect(pane.rows).toEqual([
      {
        key: "bars-backfill",
        cells: [{ text: "bars-backfill" }, { text: "Retain daily price history", tone: "dim" }],
        detail: {
          title: "mantik bars-backfill",
          parts: [{ lines: [{ kind: "text", text: "Retain daily price history" }] }],
          log: { heading: "mantik bars-backfill --help", path: "/api/commands/bars-backfill/help", empty: "It prints no help." },
        },
      },
    ]);
  });
});
