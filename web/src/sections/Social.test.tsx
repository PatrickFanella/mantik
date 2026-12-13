import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import input from "./testdata/social-input.json";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** serve answers each path from a table; a path it does not list is a 404. */
function serve(answers: Record<string, unknown>) {
  return vi.fn(async (url: string) => (url in answers ? json(answers[url]) : json({ error: "not here" }, 404)));
}

const paths = () => vi.mocked(fetch).mock.calls.map((c) => c[0]);

function open(path: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const columns = () => screen.getAllByRole("columnheader").map((h) => h.textContent);
const firstColumn = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

describe("Social", () => {
  beforeEach(() => vi.spyOn(window, "scrollTo").mockImplementation(() => {})); // jsdom has no scrolling; the router resets it on navigation
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Accounts reads the journal and shows each watch's stocks and state", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.catalog }));
    open("/social/accounts");
    expect(await screen.findByText("ann.bsky.social")).toBeTruthy();
    expect(paths()).toEqual(["/v1/social-history"]);
    expect(columns()).toEqual(["Account", "Stocks", "Posts", "State", "Last read", "Actions"]); // the last is each row's menu
    const bob = screen.getByText("any stock").closest("tr")!;
    expect(within(bob).getByText("failing")).toBeTruthy();
    expect(screen.getByText("6 rows")).toBeTruthy();
  });

  it("Accounts opens a watch to its problem and its posts", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.catalog }));
    open("/social/accounts?row=watch-bob");
    const detail = await screen.findByRole("region", { name: "bob" });
    expect(within(detail).getByText("bluesky rate limited")).toBeTruthy();
    expect(within(detail).getByText("problem")).toBeTruthy();
    expect(within(detail).getByText("Posts")).toBeTruthy();
    expect(within(detail).getByText(/Any stock: \$GME/)).toBeTruthy();
  });

  it("Posts adds the newest page of the archive when the journal has archived", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.catalog, "/v1/social-archive?kind=entry": input.archive }));
    open("/social/posts");
    expect(await screen.findByText("An archived post about $SPY")).toBeTruthy();
    expect(paths()).toContain("/v1/social-archive?kind=entry");
    expect(screen.getByText("7 rows")).toBeTruthy();
    expect(columns()).toEqual(["Posted", "Account", "Stocks", "Post", "Actions"]); // the last is each row's menu
  });

  it("Posts shows the journal's posts when the archive cannot be read", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.catalog })); // the archive answers 404
    open("/social/posts");
    expect(await screen.findByText("5 rows")).toBeTruthy();
    expect(screen.queryByText("An archived post about $SPY")).toBeNull();
  });

  it("Posts does not read the archive when the journal has none", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.no_history }));
    open("/social/posts");
    expect(await screen.findByText("No followed account has posted about its stocks yet.")).toBeTruthy();
    expect(paths()).toEqual(["/v1/social-history"]);
  });

  it("Posts links each stock a post names, in the table and in the row's details", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.catalog }));
    const router = open("/social/posts");
    const link = await screen.findByRole("link", { name: "MSFT" });
    expect(link.getAttribute("href")).toBe("/stocks/MSFT");
    expect(link.closest("td")?.textContent).toBe("MSFT AAPL");
    // Pressing the link goes to the stock, and does not open the row.
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/MSFT"));
  });

  it("Posts opens a post to its text, facts and stock links", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.catalog }));
    const sha = input.catalog.history[1].sha256; // the first post of watch-ann
    const router = open(`/social/posts?row=${sha}`);
    const detail = await screen.findByRole("region", { name: "ann.bsky.social" });
    expect(within(detail).getByRole("link", { name: "AAPL" }).getAttribute("href")).toBe("/stocks/AAPL");
    expect(within(detail).getByText("Buying more $AAPL after the call.")).toBeTruthy();
    expect(within(detail).getByText("started research")).toBeTruthy();
    expect(within(detail).getByText("yes")).toBeTruthy();
    fireEvent.click(within(detail).getByRole("link", { name: "AAPL" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/AAPL"));
  });

  it("Research started lists the posts that started research, newest first", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-research-dispatches": input.research }));
    open("/social/research");
    expect(await screen.findByRole("link", { name: "MSFT" })).toBeTruthy();
    expect(paths()).toEqual(["/v1/social-research-dispatches"]);
    expect(columns()).toEqual(["Stock", "When", "Case"]);
    expect(firstColumn()).toEqual(["failed", "AAPL", "—", "AAPL", "MSFT", "AAPL"]);
  });

  it("Insider filings reads the filings, the cases and the archive, and says the rule", async () => {
    vi.stubGlobal(
      "fetch",
      serve({ "/v1/sec-market-filings": input.filings, "/v1/sec-market-research": input.opened, "/v1/sec-market-research/archive": input.insider_archive }),
    );
    open("/social/insider");
    expect(await screen.findByText(/^An open-market buy of \$100K or more by an officer or director/)).toBeTruthy();
    expect(screen.getByText(/1 of 256 cases used. 2 finished and archived./)).toBeTruthy();
    expect(paths()).toEqual(["/v1/sec-market-filings", "/v1/sec-market-research", "/v1/sec-market-research/archive"]);
    expect(columns()).toEqual(["Filed", "Stock", "Bought", "What happened", "Who"]);
    expect(screen.getAllByText("research finished")).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "AAPL" })).toHaveLength(2);
  });

  it("Insider filings says the intake is off without reading the cases", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/sec-market-filings": input.unconfigured }));
    open("/social/insider");
    expect(await screen.findByText("Insider filings for all stocks are off. Start the service with --sec-market-filings to read them.")).toBeTruthy();
    expect(paths()).toEqual(["/v1/sec-market-filings"]);
  });

  it("Insider filings shows the filings when the archive cannot be read", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/sec-market-filings": input.filings, "/v1/sec-market-research": input.opened }));
    open("/social/insider");
    expect(await screen.findByText("9 rows")).toBeTruthy();
  });

  it("Limits draws the bars, the archive and how soon posts are read", async () => {
    const delays = { groups: [{ provider: "bluesky", captures: 41, availability: { min_ms: 900, median_ms: 90_000, mean_ms: 90_000, max_ms: 5 * 3_600_000 } }] };
    vi.stubGlobal(
      "fetch",
      serve({ "/v1/social-history": input.catalog, "/v1/social-research-dispatches": { records: new Array(240).fill({}) }, "/v1/social-delay-profile": delays }),
    );
    open("/social/limits");
    expect(await screen.findByText("Posts and account changes kept: 6 of 512")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Posts and account changes kept" }).dataset.tone).toBe("good");
    expect(screen.getByText("Posts that started research: 240 of 256")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Posts that started research" }).dataset.tone).toBe("bad");
    expect(screen.getByText("In the archive: 2 older posts and records, 4 finished research starts")).toBeTruthy();
    const group = await screen.findByRole("region", { name: "How soon after posting Mantik reads a post (bluesky)" });
    expect(within(group).getByText("Usually").nextSibling?.textContent).toBe("1m");
    expect(within(group).getByText("Slowest").nextSibling?.textContent).toBe("5h");
  });

  it("Limits says what it can when the research starts and the delays cannot be read", async () => {
    vi.stubGlobal("fetch", serve({ "/v1/social-history": input.no_history }));
    open("/social/limits");
    expect(await screen.findByText("Posts and account changes kept: 0 of 512")).toBeTruthy();
    expect(screen.queryByText(/Posts that started research/)).toBeNull();
    expect(screen.queryByText(/In the archive/)).toBeNull();
  });
});
