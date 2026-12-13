import { describe, expect, it } from "vitest";
import expected from "./testdata/services-rows.json";
import units from "./testdata/services.json";
import type { Detail } from "@/table/pane";
import { down, servicesPane, unitState, type Unit } from "./services";

const all: Unit[] = units;

// factsOf is the labelled facts an opened row starts with.
function factsOf(detail: Detail) {
  const part = detail.parts[0];
  return part && "facts" in part ? part.facts : undefined;
}

describe("servicesPane", () => {
  it("gives the terminal app's rows, order and tones", () => {
    // Times are left out, because each side writes them in its own zone.
    const rows = servicesPane(all, new Date()).rows.map((r) => ({
      key: r.key,
      cells: r.cells.map((c, i) => ({
        text: i === 2 ? "" : i === 1 && c.text.startsWith("next run ") ? "next run" : c.text,
        tone: c.tone ?? "none",
        ...(c.num === undefined ? {} : { num: c.num }),
      })),
    }));
    expect(rows).toEqual(expected);
  });

  it("has the terminal app's columns, with the last two the ones a phone hides", () => {
    const pane = servicesPane(all, new Date());
    expect(pane.columns.map((c) => c.title)).toEqual(["Service", "State", "Next run", "What it does"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["next", "what"]);
    expect(pane.empty).toBe("Mantik has no background services on this machine.");
  });

  it("writes a timer's next run as a weekday and clock, and today's times as a clock", () => {
    const timer = all.find((u) => u.unit === "mantik-qual-collect.timer")!;
    expect(unitState(timer)).toEqual([expect.stringMatching(/^next run (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d\d:\d\d$/), "good"]);
    const now = new Date(timer.next!);
    const row = servicesPane([timer], now).rows[0];
    expect(row.cells[2].text).toMatch(/^\d\d:\d\d:\d\d$/);
    expect(row.cells[2].num).toBe(Math.floor(Date.parse(timer.next!) / 1000));
  });

  it("opens a row to its facts and, as its detail, its log", () => {
    const timer = all.find((u) => u.unit === "mantik-qual-collect.timer")!;
    const detail = servicesPane([timer], new Date()).rows[0].detail!;
    expect(detail.title).toBe("mantik-qual-collect.timer");
    const facts = factsOf(detail);
    expect(facts?.map(([label]) => label)).toEqual(["What it does", "State", "Next run", "Last run"]);
    expect(facts?.[0]).toEqual(["What it does", "Collector timer every weekday"]);
    expect(facts?.[2][1]).toMatch(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) 14 Dec 2026 \d\d:\d\d$/);
    expect(detail.log).toEqual({ heading: "Log, newest first", path: "/api/services/log?unit=mantik-qual-collect.timer" });
    const supervisor = servicesPane(all, new Date()).rows[0].detail!;
    expect(factsOf(supervisor)?.map(([label]) => label)).toEqual(["What it does", "State"]);
  });

  it("asks for a container's log by its name, escaped", () => {
    const row = servicesPane([{ unit: "a b&c", active: "active", sub: "Up", description: "", docker: true, timed: false }], new Date()).rows[0];
    expect(row.detail?.log?.path).toBe("/api/services/log?unit=a%20b%26c");
  });
});

describe("down", () => {
  const base = { sub: "x", description: "", docker: false, timed: false };
  it("is hostinfo.Unit.Down", () => {
    expect(down({ ...base, unit: "mantik-supervisor.service", active: "inactive" })).toBe(true);
    expect(down({ ...base, unit: "mantik-safety-quotes.service", active: "activating" })).toBe(true);
    expect(down({ ...base, unit: "mantik-x.timer", active: "inactive" })).toBe(true);
    expect(down({ ...base, unit: "mantik-x.service", active: "inactive" })).toBe(false);
    expect(down({ ...base, unit: "mantik-x.service", active: "failed" })).toBe(true);
    expect(down({ ...base, unit: "c", active: "active", sub: "Up (unhealthy)", docker: true })).toBe(true);
    expect(down({ ...base, unit: "c", active: "exited", docker: true })).toBe(true);
    expect(down({ ...base, unit: "c", active: "active", sub: "Up 1 hour", docker: true })).toBe(false);
  });
});
