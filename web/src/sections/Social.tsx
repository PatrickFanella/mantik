// The Social tab's tables: Accounts, Posts, Research started and Insider
// filings. Limits is a page of its own (Limits.tsx).
import type { socialwatch, storage } from "@/api/types.gen";
import { readService } from "@/lib/api";
import { insiderPane, type InsiderAnswer } from "./insider";
import { postsPane } from "./posts";
import { researchPane } from "./research";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";
import { watchesPane } from "./watches";

export function AccountsSection(props: SectionProps) {
  return <TableSection path="/v1/social-history" toPane={watchesPane} {...props} />;
}

// A failed read of the archive leaves it out, as in the terminal app: the
// journal's own posts are enough. Older pages are read with before=.
async function readOptional<T>(path: string, signal?: AbortSignal): Promise<T | undefined> {
  try {
    return await readService<T>(path, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    return undefined;
  }
}

type PostsAnswer = { catalog: socialwatch.Catalog; archive?: storage.SocialArchivePage };

async function readPosts(path: string, signal?: AbortSignal): Promise<PostsAnswer> {
  const catalog = await readService<socialwatch.Catalog>(path, signal);
  const archive = catalog.archived ? await readOptional<storage.SocialArchivePage>("/v1/social-archive?kind=entry", signal) : undefined;
  return { catalog, archive };
}

const toPosts = ({ catalog, archive }: PostsAnswer, readAt: Date) => postsPane(catalog, archive, readAt);

export function PostsSection(props: SectionProps) {
  return <TableSection path="/v1/social-history" read={readPosts} toPane={toPosts} {...props} />;
}

export function ResearchStartedSection(props: SectionProps) {
  return <TableSection path="/v1/social-research-dispatches" toPane={researchPane} {...props} />;
}

async function readInsider(path: string, signal?: AbortSignal): Promise<InsiderAnswer> {
  const filings = await readService<InsiderAnswer["filings"]>(path, signal);
  if (!filings.configured) return { filings };
  const opened = await readService<NonNullable<InsiderAnswer["opened"]>>("/v1/sec-market-research", signal);
  const archive = opened.archived > 0 ? await readOptional<NonNullable<InsiderAnswer["archive"]>>("/v1/sec-market-research/archive", signal) : undefined;
  return { filings, opened, archive };
}

export function InsiderSection(props: SectionProps) {
  return <TableSection path="/v1/sec-market-filings" read={readInsider} toPane={insiderPane} {...props} />;
}
