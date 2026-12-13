// Social › Accounts, copied from watchesPane in internal/cli/tui_sections.go:
// the followed accounts, what each looks for and its state.
// TestWebSocialFixture writes Go's rows for testdata/social-input.json to
// testdata/social.json, and watches.test.ts expects the same rows here.
import type { socialwatch } from "@/api/types.gen";
import { shortTime } from "@/lib/time";
import { plain, plural } from "@/lib/words";
import { timeCell, type Pane, type Row, type Tone } from "@/table/pane";
import { postText, watchName, watchStocks } from "./social";

/** isZero is Go's Time.IsZero for a time that came as JSON text. */
export function isZero(iso: string | undefined): boolean {
  return iso === undefined || iso.startsWith("0001-01-01T00:00:00");
}

/** How many posts a watch's details list. */
const listedPosts = 60;

export function watchesPane(c: socialwatch.Catalog, now: Date): Pane {
  const history = c.history ?? [];
  const posts = new Map<string, number>();
  for (const entry of history) {
    if (entry.capture) posts.set(entry.capture.command.watch_id, (posts.get(entry.capture.command.watch_id) ?? 0) + 1);
  }
  const rows: Row[] = (c.watches ?? []).map((w) => {
    const p = w.policy.command.policy;
    let state = "reading";
    let tone: Tone = "good";
    if (!p.enabled) [state, tone] = ["paused", "dim"];
    else if (p.provider !== "bluesky") [state, tone] = [p.provider, "none"];
    else if (w.connector_error) [state, tone] = ["failing", "bad"];
    else if (isZero(w.last_checked_at)) [state, tone] = ["waiting", "warn"];
    const n = posts.get(p.id) ?? 0;
    const name = watchName(w);
    const facts: Record<string, string> = {
      Account: name,
      "Looks for": watchStocks(p),
      State: state,
      "Posts kept": String(n),
      "Posts may be": `up to ${plural(Math.trunc(p.max_observation_delay_seconds / 3600), "hour")} old`,
      "Last read": shortTime(new Date(w.last_checked_at ?? "0001-01-01T00:00:00Z"), now),
      "Followed since": shortTime(new Date(w.policy.registered_at), now),
      Version: String(w.policy.version),
      "Account ID": p.account_id,
    };
    if (w.connector_error) facts.Problem = plain(w.connector_error).replaceAll("_", " ");
    if (p.provider === "bluesky" && w.connector_handle) facts.Profile = "https://bsky.app/profile/" + plain(w.connector_handle);
    const parts: { heading?: string; value: unknown }[] = [{ value: facts }];
    const lines: string[] = [];
    for (let i = history.length - 1; i >= 0 && lines.length < listedPosts; i--) {
      const capture = history[i].capture;
      if (capture && capture.command.watch_id === p.id) lines.push(`${shortTime(new Date(capture.source.occurred_at), now)}  ${postText(capture.source)}`);
    }
    if (lines.length > 0) parts.push({ heading: "Posts", value: lines });
    return {
      key: p.id,
      cells: [{ text: name }, { text: plain(watchStocks(p)) }, { text: String(n), num: n }, { text: plain(state), tone }, timeCell(w.last_checked_at, now)],
      detail: {
        title: name,
        parts,
        watch: { provider: p.provider, accountId: p.account_id, name, enabled: p.enabled, anyStock: p.any_stock ?? false, symbols: p.symbols ?? [] },
      },
    };
  });
  return {
    columns: [
      { id: "account", title: "Account" },
      { id: "stocks", title: "Stocks", width: 22 },
      { id: "posts", title: "Posts", width: 6, right: true },
      { id: "state", title: "State", width: 12 },
      { id: "read", title: "Last read", width: 13, optional: true },
    ],
    rows,
    empty: "You follow no accounts. Press b to add one.",
  };
}
