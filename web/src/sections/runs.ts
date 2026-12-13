// Runs › Output and Runs › All commands, copied from loadJobs and
// loadCommands in internal/cli/tui_actions.go. Output lists the runs mantik
// web started, newest first, from GET /api/jobs; TestWebJobsFixture writes
// Go's cells for testdata/jobs.json to testdata/jobs-rows.json, and
// runs.test.ts expects the same here. All commands lists GET /api/commands.
import type { Job } from "@/jobs/api";
import { plain } from "@/lib/text";
import { timeCell, type Pane, type Row, type Tone } from "@/table/pane";

/** JobList is what GET /api/jobs answers. */
export interface JobList {
  jobs: Job[];
}

/** CommandList is web.CommandList, GET /api/commands: the commands the
 * terminal app offers, and the collector's settings file, which the command
 * form names, with whether it exists. */
export interface CommandList {
  commands: { name: string; about: string }[];
  settings_file: string;
  settings_found: boolean;
}

/** goDuration writes a whole number of seconds as Go's time.Duration does:
 * 0s, 45s, 1m5s, 2h0m5s. */
export function goDuration(seconds: number): string {
  const s = Math.trunc(seconds);
  if (s < 0) return `-${goDuration(-s)}`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h${m}m${s % 60}s`;
  if (m > 0) return `${m}m${s % 60}s`;
  return `${s}s`;
}

const stateTone: Record<Job["state"], Tone> = { running: "warn", done: "good", failed: "bad" };

/** jobsPane is the terminal app's Runs › Output. A run that has not ended has
 * run until now. */
export function jobsPane(data: JobList, now: Date): Pane {
  const rows: Row[] = data.jobs.map((j) => {
    const started = Date.parse(j.started);
    const took = ((j.ended ? Date.parse(j.ended) : now.getTime()) - started) / 1000;
    const title = plain(j.title);
    return {
      key: String(j.id),
      cells: [timeCell(j.started, now), { text: title }, { text: j.state, tone: stateTone[j.state] }, { text: goDuration(took), num: took }],
      detail: {
        title,
        parts: [{ lines: [{ kind: "meta", text: j.command }, ...(j.error ? [{ kind: "text" as const, text: `Failed: ${j.error}` }] : [])] }],
        log: { heading: "Output", path: `/api/jobs/${j.id}`, ...(j.state === "running" ? { stream: `/api/jobs/${j.id}/events` } : {}), follow: true, empty: "It has printed nothing." },
      },
    };
  });
  return {
    columns: [
      { id: "started", title: "Started", width: 13 },
      { id: "run", title: "Run" },
      { id: "state", title: "State", width: 12 },
      { id: "took", title: "Took", width: 8, right: true, optional: true },
    ],
    rows,
    empty: "Nothing has been started from the web app yet.",
  };
}

/** runState is the state an Output row shows: running, done or failed. */
export function runState(row: Row | undefined): string | undefined {
  return row?.cells[2]?.text;
}

/** commandsPane is the terminal app's Runs › All commands. A row opens to
 * what the command's --help prints. */
export function commandsPane(data: CommandList): Pane {
  return {
    columns: [
      { id: "command", title: "Command", width: 34 },
      { id: "what", title: "What it does" },
    ],
    rows: data.commands.map((c) => ({
      key: c.name,
      cells: [{ text: plain(c.name) }, { text: plain(c.about), tone: "dim" }],
      detail: {
        title: `mantik ${c.name}`,
        parts: [{ lines: [{ kind: "text", text: plain(c.about) }] }],
        log: { heading: `mantik ${c.name} --help`, path: `/api/commands/${encodeURIComponent(c.name)}/help`, empty: "It prints no help." },
      },
    })),
    empty: "mantik web offers no commands.",
  };
}
