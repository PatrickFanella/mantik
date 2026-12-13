// System › Activity, copied from loadActivity and activityPane in
// internal/cli/tui_sections.go: the newest events first.
// TestWebActivityFixture writes Go's rows for testdata/activity.json to
// testdata/activity-rows.json, and activity.test.ts expects the same here.
import type { domain } from "@/api/types.gen";
import { readService } from "@/lib/api";
import { jsonTime, scalarText } from "@/lib/fields";
import { plain } from "@/lib/words";
import { timeCell, type Pane, type Row } from "@/table/pane";

/** The terminal app shows this many events (its --limit, at most 100). */
const limit = 100;

/** readActivity reads the newest events as the terminal app does: one event
 * to learn where the history ends, then the last `limit` events up to it. */
export async function readActivity(_path: string, signal?: AbortSignal): Promise<domain.ActivityPage> {
  const end = await readService<domain.ActivityPage>("/v1/activity?limit=1", signal);
  const after = Math.max(0, end.through - limit);
  return readService<domain.ActivityPage>(`/v1/activity?limit=${limit}&after=${after}&through=${end.through}`, signal);
}

// jsonPath reads a value such as "event.exception.code".
function at(v: unknown, path: string): unknown {
  for (const part of path.split(".")) {
    if (v === null || typeof v !== "object") return undefined;
    v = (v as Record<string, unknown>)[part];
  }
  return v;
}

const aboutPaths = ["event.exception.code", "event.case_id", "event.observation_id", "event.exception_id"];

/** activityPane builds the table; now writes the times. */
export function activityPane(page: domain.ActivityPage, now: Date): Pane {
  const rows: Row[] = [];
  const items = page.items ?? [];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const number = scalarText(at(item, "sequence")) ?? "";
    const kind = scalarText(at(item, "event.kind")) ?? "";
    const when = at(item, "event.at");
    let about = "—";
    for (const path of aboutPaths) {
      const text = scalarText(at(item, path));
      if (text !== undefined && text !== "—") {
        about = text.replaceAll("_", " ");
        break;
      }
    }
    rows.push({
      key: number,
      cells: [
        timeCell(typeof when === "string" && jsonTime(when) ? when : undefined, now),
        { text: plain(number) },
        { text: plain(kind.replaceAll(".", " ").replaceAll("_", " ")) },
        { text: plain(about) },
      ],
      detail: { title: kind.replaceAll(".", " "), parts: [{ value: item.event }] },
    });
  }
  return {
    columns: [
      { id: "when", title: "When", width: 13 },
      { id: "number", title: "Number", width: 8, right: true, optional: true },
      { id: "what", title: "What happened" },
      { id: "about", title: "About", optional: true },
    ],
    rows,
    empty: "Nothing has happened yet.",
  };
}
