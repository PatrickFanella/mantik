// System › Services, copied from unitsPane in internal/cli/tui_sections.go:
// Mantik's systemd user units and compose containers with their state and
// next run, as GET /api/services lists them. TestWebServicesFixture writes
// Go's rows for testdata/services.json to testdata/services-rows.json, and
// services.test.ts expects the same rows here.
import { plain } from "@/lib/text";
import { shortTime, unixSeconds, weekdayClock, weekdayTime } from "@/lib/time";
import type { Cell, Pane, Row, Tone } from "@/table/pane";

/** Unit is hostinfo.Unit in internal/hostinfo: one of Mantik's background
 * services on the machine mantik web runs on. Times are RFC 3339 and left out
 * when unknown. */
export interface Unit {
  unit: string;
  load?: string;
  active: string;
  sub: string;
  description: string;
  next?: string;
  last?: string;
  docker: boolean;
  timed: boolean;
  /** warnings is what the terminal app says before start, restart and stop
   * (hostinfo.Unit.Warning), by verb. A container has none. */
  warnings?: Record<string, string>;
}

/** ServiceLog is what GET /api/services/log answers: the newest 200 lines,
 * newest first. */
export interface ServiceLog {
  unit: string;
  lines: string[];
}

/** servicesPath is the local route the section reads. */
export const servicesPath = "/api/services";

const supervisor = "mantik-supervisor.service";
const quotes = "mantik-safety-quotes.service";

/** down is hostinfo.Unit.Down: the supervisor, its quotes and every timer
 * must be active, a container running and healthy, any other unit not failed. */
export function down(u: Unit): boolean {
  if (u.docker) return u.active !== "active" || u.sub.includes("unhealthy");
  if (u.unit === supervisor || u.unit === quotes || u.unit.endsWith(".timer")) return u.active !== "active";
  return u.active === "failed";
}

/** unitState says in words what the service is doing, as tuiUnit.state does. */
export function unitState(u: Unit): [string, Tone] {
  const timer = u.unit.endsWith(".timer");
  const next = u.next ? new Date(u.next) : undefined;
  if (down(u)) return [`${u.active} (${u.sub})`, "bad"];
  if (u.docker) return [u.sub.toLowerCase(), "good"];
  if (timer && next) return [`next run ${weekdayClock(next)}`, "good"];
  if ((u.active === "active" && !timer) || (u.active === "activating" && u.timed)) return ["running", "good"];
  if (u.timed && u.active === "inactive") return ["waits for its next run", "dim"];
  return [`${u.active} (${u.sub})`, "dim"];
}

/** unitsPane builds the table; now writes the times. */
export function servicesPane(units: Unit[], now: Date): Pane {
  const rows: Row[] = units.map((u) => {
    const [state, tone] = unitState(u);
    const next: Cell = u.next ? { text: shortTime(new Date(u.next), now), tone: "dim", num: unixSeconds(u.next) } : { text: "" };
    const facts: [string, string][] = [
      ["What it does", plain(u.description)],
      ["State", state],
    ];
    if (u.next) {
      facts.push(["Next run", weekdayTime(new Date(u.next))], ["Last run", u.last ? shortTime(new Date(u.last), now) : "—"]);
    }
    return {
      key: u.unit,
      cells: [{ text: plain(u.unit) }, { text: plain(state), tone }, next, { text: plain(u.description) }],
      detail: { title: u.unit, parts: [{ facts }], service: { docker: u.docker, warnings: u.warnings }, log: { heading: "Log, newest first", path: `/api/services/log?unit=${encodeURIComponent(u.unit)}` } },
    };
  });
  return {
    columns: [
      { id: "service", title: "Service", width: 30 },
      { id: "state", title: "State", width: 24 },
      { id: "next", title: "Next run", width: 13, optional: true },
      { id: "what", title: "What it does", optional: true },
    ],
    rows,
    empty: "Mantik has no background services on this machine.",
  };
}
