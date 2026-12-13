import { afterEach, describe, expect, it, vi } from "vitest";
import type { domain } from "@/api/types.gen";
import { activityPane, readActivity } from "./activity";
import page from "./testdata/activity.json";
import expected from "./testdata/activity-rows.json";

const events: domain.ActivityPage = page as unknown as domain.ActivityPage;
const rows = (p: domain.ActivityPage) =>
  activityPane(p, new Date()).rows.map((r) => ({
    key: r.key,
    cells: r.cells.map((c, i) => ({ text: i === 0 ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })),
  }));

describe("activityPane", () => {
  it("gives the terminal app's rows, newest first", () => {
    expect(rows(events)).toEqual(expected.some.rows);
    expect(rows(events).map((r) => r.key)).toEqual(["90", "88", "87", "85", "84", "83", "81"]);
  });

  it("says nothing has happened yet", () => {
    const none: domain.ActivityPage = { ...events, items: null };
    expect(rows(none)).toEqual(expected.none.rows);
    expect(activityPane(none, new Date()).empty).toBe("Nothing has happened yet.");
  });

  it("has the terminal app's columns, with Number and About the ones a phone hides", () => {
    const pane = activityPane(events, new Date());
    expect(pane.columns.map((c) => c.title)).toEqual(["When", "Number", "What happened", "About"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["number", "about"]);
  });

  it("opens a row to the event under its kind", () => {
    const row = activityPane(events, new Date()).rows.find((r) => r.key === "84");
    expect(row?.detail?.title).toBe("routing_state changed"); // the terminal app only replaces the dot here
    expect(row?.detail?.parts).toEqual([{ value: events.items?.find((i) => i.sequence === 84)?.event }]);
  });

  it("writes a time that is missing as a dash", () => {
    const row = activityPane(events, new Date()).rows.find((r) => r.key === "88");
    expect(row?.cells[0].text).toBe("—");
  });
});

describe("readActivity", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks where the history ends, then for the last 100 events up to it", async () => {
    const answer = (through: number) => new Response(JSON.stringify({ ...events, through }), { headers: { "Content-Type": "application/json" } });
    for (const [through, after] of [
      [350, 250],
      [90, 0],
      [100, 0],
    ]) {
      const fetch = vi.fn(async () => answer(through));
      vi.stubGlobal("fetch", fetch);
      await readActivity("/v1/activity");
      expect(fetch.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["/v1/activity?limit=1", `/v1/activity?limit=100&after=${after}&through=${through}`]);
    }
  });
});
