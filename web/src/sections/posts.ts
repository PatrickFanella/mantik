// Social › Posts, copied from postsPane in internal/cli/tui_sections.go: the
// posts the followed accounts made about their stocks, newest first, with the
// newest page of the archive when the journal has archived entries.
// TestWebSocialFixture writes Go's rows for testdata/social-input.json to
// testdata/social.json, and posts.test.ts expects the same rows here.
import type { socialwatch, storage } from "@/api/types.gen";
import { plain } from "@/lib/words";
import { timeCell, type Pane, type Row } from "@/table/pane";
import { postLink, postText, watchNames } from "./social";

/** entries joins the journal's entries with the archive's newest page, oldest
 * first, and drops a sequence number that both have. */
export function postEntries(c: socialwatch.Catalog, archive: storage.SocialArchivePage | undefined): socialwatch.Entry[] {
  const history = c.history ?? [];
  if (!archive) return history;
  // A stable sort, as Go's slices.SortStableFunc.
  const all = [...(archive.entries ?? []), ...history].sort((a, b) => a.sequence - b.sequence);
  return all.filter((e, i) => i === 0 || e.sequence !== all[i - 1].sequence);
}

export function postsPane(c: socialwatch.Catalog, archive: storage.SocialArchivePage | undefined, now: Date): Pane {
  const names = watchNames(c);
  const entries = postEntries(c, archive);
  const rows: Row[] = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const p = entry.capture;
    if (!p) continue;
    const o = p.source;
    const name = plain(names.get(o.source.account_id) ?? "");
    const text = postText(o);
    const started = p.research_request ? "yes" : p.research_request_duplicate ? "no, the same claim already had" : "no";
    const facts: Record<string, string> = {
      Post: text,
      Posted: o.occurred_at,
      Read: o.observed_at,
      Kind: plain(o.kind),
      "Started research": started,
      Status: plain(p.policy_status.replaceAll("_", " ")),
    };
    const link = postLink(o.source);
    if (link) facts.Link = link;
    const symbols = o.symbols ?? [];
    rows.push({
      key: entry.sha256,
      cells: [timeCell(o.occurred_at, now), { text: name }, { text: symbols.join(" "), stocks: symbols }, { text: text }],
      detail: { title: name || "Post", stocks: symbols, parts: [{ value: facts }] },
    });
  }
  return {
    columns: [
      { id: "posted", title: "Posted", width: 13 },
      { id: "account", title: "Account", width: 20, optional: true },
      { id: "stocks", title: "Stocks", width: 12 },
      { id: "post", title: "Post" },
    ],
    rows,
    empty: "No followed account has posted about its stocks yet.",
  };
}
