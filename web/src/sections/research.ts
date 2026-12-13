// Social › Research started, copied from the terminal app's recordsOf with
// researchStartedColumns (internal/cli/tui_sections.go, tui_json.go): the
// research that posts started, newest first. TestWebSocialFixture writes Go's
// rows for testdata/social-input.json to testdata/social.json, and
// research.test.ts expects the same rows here.
import type { domain } from "@/api/types.gen";
import { scalarText } from "@/lib/fields";
import { plain } from "@/lib/words";
import { timeCell, type Cell, type Pane, type Row } from "@/table/pane";
import { wordTone } from "./problems";

/** What GET /v1/social-research-dispatches answers. */
export interface ResearchDispatches {
  records: domain.SocialResearchDispatch[] | null;
}

/** valueCell is recordRow's cell for a value: its text, with a tone for the few
 * words that mean the same in every record. */
function valueCell(v: string | undefined): Cell {
  const text = scalarText(v === undefined ? undefined : plain(v)) ?? "—";
  return { text, tone: wordTone(text) };
}

export function researchPane(answer: ResearchDispatches, now: Date): Pane {
  const seen = new Map<string, number>();
  const rows: Row[] = (answer.records ?? []).map((d, index) => {
    const link = d.links?.[0];
    // The first non-empty value of each column, as recordRow reads it.
    const stock = link?.symbol ? link.symbol : undefined;
    const caseID = link?.case_id ? link.case_id : undefined;
    const stockCell = valueCell(stock);
    let key = stockCell.text !== "—" ? stockCell.text : String(index);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) key += ` #${n}`;
    return {
      key,
      cells: [stock ? { ...stockCell, stocks: [stock] } : stockCell, timeCell(d.at, now), valueCell(caseID)],
      detail: { title: stock ? `Research on ${stock}` : "Research started", stocks: stock ? [stock] : undefined, parts: [{ value: d }] },
    };
  });
  rows.reverse();
  return {
    columns: [
      { id: "stock", title: "Stock", width: 8 },
      { id: "when", title: "When", width: 13 },
      { id: "case", title: "Case", optional: true },
    ],
    rows,
    empty: "No post has started research yet.",
  };
}
