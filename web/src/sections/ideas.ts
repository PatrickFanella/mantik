// Trading › Ideas, copied from ideasPane in internal/cli/tui_sections.go. The
// registries are built into mantik, so the page reads them from mantik web's
// GET /api/ideas (internal/web/ideas.go), with the runs the service recorded.
// testdata/trading.json holds Go's rows for the same answer (windows.ts).
import type { storage } from "@/api/types.gen";
import { plainText, wordTone } from "@/lib/money";
import type { Pane, Row, Tone } from "@/table/pane";
import { textCell } from "./trading-words";

/** IdeasAnswer is web.Ideas in internal/web/ideas.go. */
export interface IdeasAnswer {
  programmes: { programme: string; hypotheses: Idea[] }[];
  runs: storage.ProgrammeRun[];
}

/** Idea is web.Idea. */
export interface Idea {
  name: string;
  registered: string;
  statement: string;
  source: string;
  proposer: string;
  signal: string;
  cadence: string;
  stocks: string;
  benchmark: string;
  test_window: string;
  spent?: { gate_id: string; family: string; policy: string; ran: string; result: string; record: string };
  replaced_by?: string;
  hold?: string;
}

export function ideasPane(answer: IdeasAnswer): Pane {
  const rows: Row[] = [];
  for (const p of answer.programmes) {
    for (const h of p.hypotheses) {
      let state = "not tested";
      let tone: Tone = "none";
      // The last run recorded for it, as Go's loop leaves it.
      const run = answer.runs.findLast((r) => r.programme === p.programme && r.hypothesis === h.name);
      const facts: Record<string, string> = {};
      const extra: [string, string][] = [];
      if (run?.outcome) {
        state = run.outcome.status.replaceAll("_", " ");
        tone = wordTone(run.outcome.status);
        extra.push(["Result", run.outcome.status + " " + (run.outcome.error ?? "")]);
      } else if (run) {
        [state, tone] = ["running", "warn"];
      } else if (h.spent) {
        [state, tone] = ["tested", "dim"];
        extra.push(["Result", h.spent.result], ["Tested on", h.spent.ran]);
      } else if (h.replaced_by) {
        [state, tone] = ["replaced", "dim"];
        const slash = h.replaced_by.indexOf("/");
        extra.push(["Replaced by", slash < 0 ? "" : h.replaced_by.slice(slash + 1)], ["Why", h.hold ?? ""]);
      } else if (h.hold) {
        [state, tone] = ["on hold", "warn"];
        extra.push(["On hold", h.hold]);
      }
      const all: [string, string][] = [
        ["Programme", p.programme],
        ["Registered", h.registered],
        ["Idea from", h.proposer],
        ["Signal", h.signal],
        ["Trades", h.cadence],
        ["Stocks", h.stocks],
        ["Compared with", h.benchmark],
        ["Tested over", h.test_window],
        ["Source", h.source],
        ...extra,
      ];
      for (const [k, v] of all) facts[k] = plainText(v);
      const parts: { heading?: string; value: unknown }[] = [{ value: { State: state, Claim: plainText(h.statement), ...facts } }];
      if (run) parts.push({ heading: "Run", value: run });
      rows.push({
        key: `${p.programme}/${h.name}`,
        cells: [textCell(h.name), { text: plainText(state), tone }, textCell(h.statement)],
        detail: { title: plainText(h.name), parts },
      });
    }
  }
  return {
    columns: [
      { id: "idea", title: "Idea", width: 18 },
      { id: "state", title: "State", width: 16 },
      { id: "claim", title: "Claim" },
    ],
    rows,
    empty: "No strategy idea is registered.",
  };
}
