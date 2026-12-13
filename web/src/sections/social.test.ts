import { describe, expect, it } from "vitest";
import type { socialwatch, storage } from "@/api/types.gen";
import { insiderPane, filingLink, shortDollars, type InsiderAnswer } from "./insider";
import { limitBar, limits, limitsView } from "./limits";
import { postsPane } from "./posts";
import { researchPane, type ResearchDispatches } from "./research";
import { postLink, postText, watchName } from "./social";
import input from "./testdata/social-input.json";
import expected from "./testdata/social.json";
import fixtureLimits from "./testdata/social-limits.json";
import { watchesPane } from "./watches";
import type { Pane } from "@/table/pane";

const catalog = input.catalog as unknown as socialwatch.Catalog;
const noHistory = input.no_history as unknown as socialwatch.Catalog;
const archive = input.archive as unknown as storage.SocialArchivePage;
const now = new Date("2026-12-12T20:44:00Z");

// The rows as Go's fixture writes them: the time columns are left out, because
// each side writes times in its own zone.
const rows = (p: Pane, timeColumns: number[]) =>
  p.rows.map((r) => ({
    key: r.key,
    cells: r.cells.map((c, i) => ({ text: timeColumns.includes(i) ? "" : c.text, tone: c.tone ?? "none", ...(c.num === undefined ? {} : { num: c.num }) })),
  }));

const insider = (a: Partial<InsiderAnswer>) => insiderPane({ filings: input.filings, ...a } as unknown as InsiderAnswer, now);
const insiderFixture = (key: "insider" | "insider_with_archive" | "insider_none" | "insider_unconfigured") => expected[key];

describe("watchesPane", () => {
  it("gives the terminal app's rows, states and tones", () => {
    expect(rows(watchesPane(catalog, now), [4])).toEqual(expected.accounts.rows);
    expect(rows(watchesPane(noHistory, now), [4])).toEqual(expected.accounts_none.rows);
  });

  it("has the terminal app's columns, with Last read the one a phone hides", () => {
    const pane = watchesPane(catalog, now);
    expect(pane.columns.map((c) => c.title)).toEqual(["Account", "Stocks", "Posts", "State", "Last read"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["read"]);
  });

  it("shows each watch's stocks or 'any stock', and a connector error as failing", () => {
    const byKey = Object.fromEntries(watchesPane(catalog, now).rows.map((r) => [r.key, r]));
    expect(byKey["watch-ann"].cells[1].text).toBe("AAPL, MSFT");
    expect(byKey["watch-bob"].cells[1].text).toBe("any stock");
    expect(byKey["watch-bob"].cells[3]).toEqual({ text: "failing", tone: "bad" });
    expect(byKey["watch-bob"].detail?.parts[0].value).toMatchObject({ Problem: "bluesky rate limited", "Looks for": "any stock", State: "failing" });
  });

  it("opens a row to its facts and the newest posts of that account", () => {
    const ann = watchesPane(catalog, now).rows.find((r) => r.key === "watch-ann");
    expect(ann?.detail?.title).toBe("ann.bsky.social");
    expect(ann?.detail?.parts[0].value).toMatchObject({
      Account: "ann.bsky.social",
      "Posts kept": "3",
      "Posts may be": "up to 2 hours old",
      Version: "3",
      "Account ID": "did-ann",
      Profile: "https://bsky.app/profile/ann.bsky.social",
    });
    const list = ann?.detail?.parts[1];
    expect(list?.heading).toBe("Posts");
    expect(list?.value).toHaveLength(3);
    expect((list?.value as string[])[0]).toMatch(/\(quote\) Same sequence/); // newest first
    expect(watchesPane(catalog, now).rows.find((r) => r.key === "watch-cy")?.detail?.parts).toHaveLength(1); // no posts, no list
  });

  it("names a watch by its handle, or by its id without the prefix", () => {
    const [ann, bob] = catalog.watches!;
    expect(watchName(ann)).toBe("ann.bsky.social");
    expect(watchName(bob)).toBe("bob");
  });
});

describe("postsPane", () => {
  it("gives the terminal app's rows, newest first", () => {
    expect(rows(postsPane(catalog, undefined, now), [0])).toEqual(expected.posts.rows);
    expect(rows(postsPane(noHistory, undefined, now), [0])).toEqual(expected.posts_none.rows);
  });

  it("adds the newest page of the archive once, by sequence number", () => {
    const pane = postsPane(catalog, archive, now);
    expect(rows(pane, [0])).toEqual(expected.posts_with_archive.rows);
    expect(pane.rows).toHaveLength(7); // 5 in the journal and 2 older; sequence 6 is in both
  });

  it("links each stock in the Stocks cell and in the row's details", () => {
    const row = postsPane(catalog, undefined, now).rows.find((r) => r.cells[2].text === "MSFT AAPL");
    expect(row?.cells[2].stocks).toEqual(["MSFT", "AAPL"]);
    expect(row?.detail?.stocks).toEqual(["MSFT", "AAPL"]);
    expect(row?.detail?.title).toBe("ann.bsky.social");
  });

  it("says whether a post started research, and where to read it", () => {
    const pane = postsPane(catalog, undefined, now);
    const facts = (text: string) => pane.rows.find((r) => r.cells[3].text.includes(text))?.detail?.parts[0].value;
    expect(facts("Buying more")).toMatchObject({ "Started research": "yes", Status: "watch matched", Kind: "post" });
    expect(facts("again")).toMatchObject({ "Started research": "no, the same claim already had", Kind: "repost" });
    expect(facts("Any stock")).toMatchObject({ "Started research": "no", Link: "https://bsky.app/profile/did:plc:did-bob/post/3kwatch-bob" });
    expect(facts("Buying more")).toMatchObject({ Post: "Buying more $AAPL after the call." });
  });

  it("names a post whose account nobody follows now", () => {
    const row = postsPane(catalog, undefined, now).rows.find((r) => r.cells[3].text.includes("XYZ"));
    expect(row?.cells[1].text).toBe("");
    expect(row?.detail?.title).toBe("Post");
  });

  it("writes a post's text and kind as the terminal app does", () => {
    const o = { kind: "quote", text: "a\tb\n c ", source: { provider: "bluesky", account_id: "x", post_id: "" } } as unknown as socialwatch.Original;
    expect(postText(o)).toBe("(quote) a b c");
    expect(postText({ ...o, kind: "post" })).toBe("a b c");
    expect(postLink({ provider: "bluesky", account_id: "x", post_id: "at://did:plc:abc/app.bsky.feed.post/3kxyz" })).toBe("https://bsky.app/profile/did:plc:abc/post/3kxyz");
    expect(postLink({ provider: "x", account_id: "x", post_id: "at://did:plc:abc/app.bsky.feed.post/3kxyz" })).toBe("");
    expect(postLink({ provider: "bluesky", account_id: "x", post_id: "at://did:plc:abc" })).toBe("");
  });
});

describe("researchPane", () => {
  const answer = input.research as unknown as ResearchDispatches;

  it("gives the terminal app's rows, newest first, with repeated stocks numbered", () => {
    expect(rows(researchPane(answer, now), [1])).toEqual(expected.research.rows);
    expect(researchPane({ records: null }, now).rows).toEqual([]);
    expect(expected.research_none.empty).toBe("No post has started research yet.");
    expect(researchPane({ records: null }, now).empty).toBe(expected.research_none.empty);
  });

  it("has the terminal app's columns", () => {
    const pane = researchPane(answer, now);
    expect(pane.columns.map((c) => c.title)).toEqual(["Stock", "When", "Case"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["case"]);
  });

  it("links the stock and opens a row to the whole record", () => {
    const row = researchPane(answer, now).rows.find((r) => r.key === "MSFT");
    expect(row?.cells[0].stocks).toEqual(["MSFT"]);
    expect(row?.detail?.stocks).toEqual(["MSFT"]);
    expect(row?.detail?.parts).toEqual([{ value: answer.records?.[1] }]);
    expect(researchPane(answer, now).rows.find((r) => r.key === "3")?.cells[0].stocks).toBeUndefined();
  });
});

describe("insiderPane", () => {
  it("gives the terminal app's rows, order and tones", () => {
    expect(rows(insider({ opened: input.opened } as Partial<InsiderAnswer>), [0])).toEqual(insiderFixture("insider").rows);
  });

  it("adds finished cases the recent filings no longer list", () => {
    const pane = insider({ opened: input.opened, archive: input.insider_archive } as unknown as Partial<InsiderAnswer>);
    expect(rows(pane, [0])).toEqual(insiderFixture("insider_with_archive").rows);
    expect(pane.rows.map((r) => r.key).slice(-2)).toEqual(["0000789019-26-000099", "0000789019-26-000098"]);
  });

  it("says the rule above the table, and how many cases are used", () => {
    const text = (p: Pane) => p.headLines?.map((l) => l.map((x) => x.text).join("")).join(" ");
    const withOpened = { opened: input.opened } as Partial<InsiderAnswer>;
    expect(text(insider(withOpened))).toBe(expected.insider.headLines);
    expect(insider(withOpened).headLines?.[0][0].tone).toBe("dim");
    const none = insiderPane({ filings: input.no_filings, opened: { capacity: 256, records: null, archived: 0 } } as unknown as InsiderAnswer, now);
    expect(text(none)).toBe(expected.insider_none.headLines);
    expect(none.empty).toBe(expected.insider_none.empty);
    expect(none.rows).toEqual([]);
  });

  it("says the intake is off when the service is not configured", () => {
    const pane = insiderPane({ filings: input.unconfigured } as unknown as InsiderAnswer, now);
    expect(pane.empty).toBe(expected.insider_unconfigured.empty);
    expect(pane.headLines).toBeUndefined();
    expect(pane.rows).toEqual([]);
  });

  it("has the terminal app's columns, with Who the one a phone hides", () => {
    const pane = insider({ opened: input.opened } as Partial<InsiderAnswer>);
    expect(pane.columns.map((c) => c.title)).toEqual(["Filed", "Stock", "Bought", "What happened", "Who"]);
    expect(pane.columns.filter((c) => c.optional).map((c) => c.id)).toEqual(["who"]);
  });

  it("links the stock, and opens a row to the filing's facts", () => {
    const pane = insider({ opened: input.opened } as Partial<InsiderAnswer>);
    const row = pane.rows.find((r) => r.key === "0000320193-26-000002");
    expect(row?.cells[1].stocks).toEqual(["AAPL"]);
    expect(row?.detail?.title).toBe("Apple Inc.");
    expect(row?.detail?.stocks).toEqual(["AAPL"]);
    expect(row?.detail?.parts[0].value).toMatchObject({
      Form: "4",
      "What happened": "bought too little",
      Owner: "A. Jones, officer, director (CEO)",
      "Owner 2": "B. Smith, officer, director (CEO)",
      Bought: "$50K in 1.0K shares",
      Sales: "0 transactions",
      Link: "https://www.sec.gov/Archives/edgar/data/320193/000032019326000002/0000320193-26-000002-index.htm",
    });
    expect(pane.rows.find((r) => r.key === "0000320193-26-000003")?.cells[1]).toEqual({ text: "—" }); // no ticker, no link
  });

  it("opens a finished case to its dates and question", () => {
    const pane = insider({ opened: input.opened, archive: input.insider_archive } as unknown as Partial<InsiderAnswer>);
    const row = pane.rows.find((r) => r.key === "0000789019-26-000099");
    expect(row?.detail?.title).toBe("Insider purchase of MSFT");
    expect(row?.detail?.parts[0].value).toMatchObject({ Question: "Why did the CEO buy?", Bought: "$12M", Accession: "0000789019-26-000099", Case: "case-0000789019-26-000099" });
  });

  it("writes dollars as Go does, rounding a tie to the even tenth", () => {
    expect([99, 100_000, 250_000_00, 125_000_000, 175_000_000, 1_200_000_000, 12_300_000_000, 100_000_000_000].map(shortDollars)).toEqual(["$1", "$1K", "$250K", "$1.2M", "$1.8M", "$12M", "$123M", "$1B"]);
    expect(filingLink("", "0000320193-26-000002")).toBe("");
    expect(filingLink("0000320193", "short")).toBe("");
  });
});

describe("limitsView", () => {
  it("has the limits the terminal app draws against", () => {
    expect(limits).toEqual(fixtureLimits);
  });

  it("colours a bar green, then amber from 70% and red from 90%, and clamps it", () => {
    expect([0, 69, 70, 89, 90, 100, 300].map((n) => limitBar("x", n, 100).tone)).toEqual(["good", "good", "warn", "warn", "bad", "bad", "bad"]);
    expect(limitBar("x", 300, 100).share).toBe(1);
    expect(limitBar("x", 1, 0).share).toBe(0);
  });

  it("counts the journal, the research starts and the archive", () => {
    const view = limitsView(catalog, 200, undefined);
    expect(view.bars.map((b) => [b.name, b.used, b.limit, b.tone])).toEqual([
      ["Posts and account changes kept", 6, 512, "good"],
      ["Posts that started research", 200, 256, "warn"],
    ]);
    expect(view.archive).toBe("In the archive: 2 older posts and records, 4 finished research starts");
    expect(view.note).toMatch(/^With automatic retention on, Mantik moves posts older than a day/);
    expect(view.delays).toEqual([]);
  });

  it("leaves out the research bar when its read failed, and the archive line when nothing is archived", () => {
    const view = limitsView(noHistory, undefined, undefined);
    expect(view.bars.map((b) => b.name)).toEqual(["Posts and account changes kept"]);
    expect(view.archive).toBeUndefined();
  });

  it("says how soon posts are read, for each provider", () => {
    const stats = (min_ms: number, median_ms: number, max_ms: number) => ({ min_ms, median_ms, mean_ms: median_ms, max_ms });
    const delays = {
      groups: [{ provider: "bluesky", captures: 41, availability: stats(900, 90_000, 5 * 3_600_000) }],
    } as unknown as socialwatch.DelayProfile;
    expect(limitsView(catalog, 1, delays).delays).toEqual([
      {
        heading: "How soon after posting Mantik reads a post (bluesky)",
        facts: [
          ["Usually", "1m"],
          ["Fastest", "just now"],
          ["Slowest", "5h"],
          ["Posts", "41"],
        ],
      },
    ]);
  });
});
