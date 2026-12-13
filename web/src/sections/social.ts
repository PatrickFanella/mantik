// Words the Social sections share, copied from internal/overview (PostText,
// WatchName) and internal/cli (postLink, watchStocks).
import type { socialwatch } from "@/api/types.gen";
import { plain } from "@/lib/words";

/** postText is what a post says, with its kind when it is not a plain post. */
export function postText(o: socialwatch.Original): string {
  const text = plain(o.text);
  return o.kind === "post" ? text : `(${plain(o.kind)}) ${text}`.trim();
}

/** watchName is how a followed account is called. */
export function watchName(w: socialwatch.WatchView): string {
  if (w.connector_handle) return plain(w.connector_handle);
  return plain(w.policy.command.policy.id.replace(/^watch-/, ""));
}

/** watchNames maps each followed account's id to its name. */
export function watchNames(c: socialwatch.Catalog): Map<string, string> {
  return new Map((c.watches ?? []).map((w) => [w.policy.command.policy.account_id, watchName(w)]));
}

/** watchStocks says what a watch looks for. */
export function watchStocks(p: socialwatch.Policy): string {
  return p.any_stock ? "any stock" : (p.symbols ?? []).join(", ");
}

/** postLink is where a post can be read, or "". */
export function postLink(s: socialwatch.SourceRef): string {
  if (s.provider !== "bluesky" || !s.post_id.startsWith("at://")) return "";
  const parts = s.post_id.slice("at://".length).split("/");
  return parts.length === 3 ? plain(`https://bsky.app/profile/${parts[0]}/post/${parts[2]}`) : "";
}
