// System › Services and System › Problems' actions: unitActions and
// problemActions in internal/cli/tui_actions.go.
import { problemsPath } from "@/sections/problems";
import { servicesPath } from "@/sections/services";
import type { Action } from "./types";

/** unitAction is one of Services' a, t and x. The terminal app asks first,
 * with the unit's warning (hostinfo.Unit.Warning, which GET /api/services
 * sends by verb); a container only gets a line saying how it is changed. */
function unitAction(key: string, label: string, verb: "start" | "restart" | "stop"): Action {
  const name = verb[0].toUpperCase() + verb.slice(1);
  return {
    key,
    label,
    needsRow: true,
    confirm: ({ row, say }) => {
      if (!row) return undefined;
      if (row.detail?.service?.docker) {
        say("Containers are changed with scripts/install.sh or docker compose.");
        return undefined;
      }
      const description = row.cells[3]?.text ?? "";
      return { title: `${name} ${row.key}?`, warning: row.detail?.service?.warnings?.[verb] ?? description };
    },
    run: async ({ row, startJob }) => {
      if (row) await startJob({ kind: "systemctl", verb, unit: row.key }, { reload: [[servicesPath]] });
    },
  };
}

export const serviceActions: Action[] = [unitAction("a", "start", "start"), unitAction("t", "restart", "restart"), unitAction("x", "stop", "stop")];

export const problemActions: Action[] = [
  {
    key: "x",
    label: "check again",
    needsRow: true,
    run: async ({ row, say, startJob }) => {
      const problem = row?.detail?.problem;
      if (!problem) return;
      if (!problem.open) {
        say("This problem is already over.");
        return;
      }
      await startJob({ kind: "recheck", exception: problem.id, title: `Checking ${problem.code.replaceAll("_", " ")}` }, { reload: [[problemsPath]] });
    },
  },
];
