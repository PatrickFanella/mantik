// System › Problems, copied from problemsPane in internal/cli/tui_sections.go:
// the recorded problems, open ones first and then newest first.
// TestWebProblemsFixture writes Go's rows for testdata/exceptions.json to
// testdata/problems.json, and problems.test.ts expects the same rows here.
import type { domain } from "@/api/types.gen";
import { compareTimes } from "@/lib/time";
import { plain } from "@/lib/words";
import { timeCell, type Pane, type Row, type Tone } from "@/table/pane";
import { capabilityName } from "./health";

/** wordTone colours a few words that mean the same in every record
 * (wordTone in internal/cli/tui_json.go). */
export function wordTone(s: string): Tone {
  switch (s.toLowerCase()) {
    case "ready":
    case "resolved":
    case "completed":
    case "passed":
    case "pass":
    case "admitted":
    case "active":
    case "current":
    case "filled":
    case "accepted":
      return "good";
    case "failed":
    case "failure":
    case "error":
    case "rejected":
    case "unavailable":
    case "halted":
    case "blocked":
      return "bad";
    case "open":
    case "degraded":
    case "missed":
    case "warning":
    case "expired":
    case "pending":
      return "warn";
    case "—":
    case "none":
    case "not_configured":
      return "dim";
  }
  return "none";
}

/** problemsPath is the service route the section reads. */
export const problemsPath = "/v1/exceptions?limit=100";

const words = (s: string) => s.replaceAll("_", " ");

/** problemsPane builds the table; now writes the times. */
export function problemsPane(page: domain.ExceptionPage, now: Date): Pane {
  const items = [...(page.items ?? [])];
  // A stable sort, as Go's slices.SortStableFunc.
  items.sort((a, b) => {
    if ((a.status === "open") !== (b.status === "open")) return a.status === "open" ? -1 : 1;
    return compareTimes(b.at, a.at);
  });
  const rows: Row[] = items.map((x) => ({
    key: x.id,
    cells: [timeCell(x.at, now), { text: plain(x.status), tone: wordTone(x.status) }, { text: plain(words(x.code)) }, { text: plain(capabilityName(x.capability ?? "")) }],
    detail: { title: words(plain(x.code)), parts: [{ value: x }], problem: { id: x.id, code: x.code, open: x.status === "open" } },
  }));
  return {
    columns: [
      { id: "seen", title: "Seen", width: 13 },
      { id: "state", title: "State", width: 10 },
      { id: "problem", title: "Problem" },
      { id: "part", title: "Part", width: 24, optional: true },
    ],
    rows,
    empty: "No problem has been recorded.",
    headLines: page.has_more ? [[{ text: "These are 100 of the recorded problems. The rest are in Records.", tone: "dim" }]] : undefined,
  };
}
