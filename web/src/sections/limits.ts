// Social › Limits, copied from loadSocialLimits in internal/cli/tui_sections.go:
// how much of the journal's and the research starts' room is used, what the
// archive holds, and how soon after posting Mantik reads a post.
// TestWebSocialFixture writes the two limits to testdata/social-limits.json,
// and limits.test.ts expects the same numbers here.
import type { socialwatch } from "@/api/types.gen";
import { ago } from "@/lib/time";
import type { Tone } from "@/table/pane";

/** socialwatch.MaxEntries and storage.MaxSocialResearchDispatches. */
export const limits = { max_entries: 512, max_research_dispatches: 256 };

export interface LimitBar {
  name: string;
  used: number;
  limit: number;
  /** share of the limit used, from 0 to 1. */
  share: number;
  tone: Tone;
}

/** limitBar is Go's bar: green below 70% of the limit, amber from 70%, red from 90%. */
export function limitBar(name: string, used: number, limit: number): LimitBar {
  const share = limit > 0 ? Math.min(1, Math.max(0, used / limit)) : 0;
  return { name, used, limit, share, tone: share >= 0.9 ? "bad" : share >= 0.7 ? "warn" : "good" };
}

export interface DelayGroup {
  heading: string;
  facts: [string, string][];
}

export interface LimitsView {
  bars: LimitBar[];
  /** archive says what the archive holds, when the journal has archived. */
  archive?: string;
  note: string;
  delays: DelayGroup[];
}

const note =
  "With automatic retention on, Mantik moves posts older than a day and finished research to the archive once either count passes half its limit. It keeps recent posts, open cases and copy-follow orders that are still working. If a limit is reached anyway, Mantik stops keeping new posts or stops starting research from them.";

/** span says how long a delay was, without "ago". */
const span = (ms: number) => ago(ms).replace(/ ago$/, "");

/** limitsView builds the page. started is how many posts have started
 * research, or undefined when that read failed; delays is undefined when its
 * read failed, as the terminal app leaves them out then. */
export function limitsView(c: socialwatch.Catalog, started: number | undefined, delays: socialwatch.DelayProfile | undefined): LimitsView {
  const bars = [limitBar("Posts and account changes kept", (c.history ?? []).length, limits.max_entries)];
  if (started !== undefined) bars.push(limitBar("Posts that started research", started, limits.max_research_dispatches));
  const a = c.archived;
  return {
    bars,
    archive: a ? `In the archive: ${a.through} older posts and records, ${a.dispatches ?? 0} finished research starts` : undefined,
    note,
    delays: (delays?.groups ?? []).map((g) => ({
      heading: `How soon after posting Mantik reads a post (${g.provider})`,
      facts: [
        ["Usually", span(g.availability.median_ms)],
        ["Fastest", span(g.availability.min_ms)],
        ["Slowest", span(g.availability.max_ms)],
        ["Posts", String(g.captures)],
      ],
    })),
  };
}
