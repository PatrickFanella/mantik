import { describe, expect, it, vi } from "vitest";
import exceptions from "@/sections/testdata/exceptions.json";
import units from "@/sections/testdata/services.json";
import { problemsPane } from "@/sections/problems";
import { servicesPane, type Unit } from "@/sections/services";
import { problemActions, serviceActions } from "./system";
import type { ActionContext } from "./types";

const ctx = (parts: Partial<ActionContext>): ActionContext => ({ say: vi.fn(), go: vi.fn(), ask: vi.fn(), form: vi.fn(), openRecords: vi.fn(), startJob: vi.fn(), ...parts });

// The supervisor and the collector carry the terminal app's own warnings,
// which hostinfo.Unit.Warning writes and GET /api/services sends.
const warnings = (description: string, supervisor = false): Record<string, string> => ({
  start: description,
  restart: supervisor ? "The supervisor protects open paper positions." : description,
  stop: supervisor ? "The supervisor protects open paper positions." : description,
});
const listed: Unit[] = (units as Unit[]).map((u) => (u.docker ? u : { ...u, warnings: warnings(u.description, u.unit === "mantik-supervisor.service") }));
const rows = servicesPane(listed, new Date()).rows;
const rowOf = (unit: string) => rows.find((r) => r.key === unit)!;

describe("System › Services actions", () => {
  it("are the terminal app's keys and labels, and act on a row", () => {
    expect(serviceActions.map((a) => [a.key, a.label, a.needsRow])).toEqual([
      ["a", "start", true],
      ["t", "restart", true],
      ["x", "stop", true],
    ]);
  });

  it("ask with the unit's warning for that verb before anything runs", () => {
    const [start, restart, stop] = serviceActions;
    const supervisor = rowOf("mantik-supervisor.service");
    const startJob = vi.fn();
    expect(start.confirm?.(ctx({ row: supervisor, startJob }))).toEqual({ title: "Start mantik-supervisor.service?", warning: "Mantik supervisor" });
    expect(restart.confirm?.(ctx({ row: supervisor }))).toEqual({ title: "Restart mantik-supervisor.service?", warning: "The supervisor protects open paper positions." });
    expect(stop.confirm?.(ctx({ row: supervisor }))).toEqual({ title: "Stop mantik-supervisor.service?", warning: "The supervisor protects open paper positions." });
    expect(startJob).not.toHaveBeenCalled();
  });

  it("run systemctl for the row's unit and read the services again afterwards", async () => {
    const startJob = vi.fn();
    await serviceActions[1].run(ctx({ row: rowOf("mantik-qual-collect.service"), startJob }));
    expect(startJob).toHaveBeenCalledWith({ kind: "systemctl", verb: "restart", unit: "mantik-qual-collect.service" }, { reload: [["/api/services"]] });
    await serviceActions[0].run(ctx({ row: rowOf("mantik-qual-collect.service"), startJob }));
    await serviceActions[2].run(ctx({ row: rowOf("mantik-qual-collect.service"), startJob }));
    expect(startJob.mock.calls.map(([r]) => r.verb)).toEqual(["restart", "start", "stop"]);
  });

  it("say how a container is changed, and ask and run nothing", async () => {
    const container = rowOf("mantik-dev-mantik-1");
    expect(container.detail?.service?.docker).toBe(true);
    for (const action of serviceActions) {
      const say = vi.fn();
      expect(action.confirm?.(ctx({ row: container, say }))).toBeUndefined();
      expect(say).toHaveBeenCalledWith("Containers are changed with scripts/install.sh or docker compose.");
    }
  });
});

describe("System › Problems action", () => {
  const rows = problemsPane(exceptions as never, new Date()).rows;
  const open = rows.find((r) => r.detail?.problem?.open)!;
  const over = rows.find((r) => r.detail?.problem && !r.detail.problem.open)!;
  const [check] = problemActions;

  it("is the terminal app's key and label, and has no confirmation", () => {
    expect([check.key, check.label, check.needsRow, check.confirm]).toEqual(["x", "check again", true, undefined]);
  });

  it("rechecks an open problem by its id, and reads the problems again afterwards", async () => {
    const startJob = vi.fn();
    await check.run(ctx({ row: open, startJob }));
    expect(startJob).toHaveBeenCalledWith({ kind: "recheck", exception: open.key, title: `Checking ${open.detail!.problem!.code.replaceAll("_", " ")}` }, { reload: [["/v1/exceptions?limit=100"]] });
  });

  it("says a closed problem is already over and runs nothing", async () => {
    const startJob = vi.fn();
    const say = vi.fn();
    await check.run(ctx({ row: over, startJob, say }));
    expect(say).toHaveBeenCalledWith("This problem is already over.");
    expect(startJob).not.toHaveBeenCalled();
  });
});
