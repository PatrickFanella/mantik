// The Bluesky keys in the whole app: Social › Accounts b e a p, Social › Posts
// o, and b from anywhere and from the palette.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { Job } from "@/jobs/api";
import { makeRouter } from "@/router";
import operations from "@/sections/testdata/operations.json";
import input from "@/sections/testdata/social-input.json";
import { blueskyActor, parseSymbols, stocksArgs } from "./bluesky";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const job = (state: Job["state"]): Job => ({ id: 7, title: "x", command: "mantik bluesky-watch", state, started: "2026-12-12T20:43:00Z", ended: "2026-12-12T20:43:01Z" });

let refusal: Response | undefined;

/** posted are the runs the page asked for, as the JSON it sent. */
const posted = () => vi.mocked(fetch).mock.calls.filter(([p, i]) => p === "/api/jobs" && i?.method === "POST").map(([, i]) => JSON.parse(String(i?.body)));
const reads = (path: string) => vi.mocked(fetch).mock.calls.filter(([p, i]) => p === path && !i?.method).length;

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}
const press = (key: string, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key });
const notice = () => screen.getByRole("status").textContent;

describe("the Bluesky words", () => {
  it("reads symbols as bluesky-watch does", () => {
    expect(parseSymbols("spy, $aapl; nvda  SPY")).toEqual(["AAPL", "NVDA", "SPY"]);
    expect(parseSymbols("  ")).toEqual([]);
    expect(() => parseSymbols("AAPL, 9X")).toThrow('"9X" is not a stock symbol');
    expect(() => parseSymbols("$1")).toThrow('"$1" is not a stock symbol');
    expect(() => parseSymbols("A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q")).toThrow("at most 16 stocks");
  });

  it("asks for any stock when no stock is listed", () => {
    expect(stocksArgs("")).toEqual(["--any-stock"]);
    expect(stocksArgs("spy nvda")).toEqual(["--symbols", "NVDA,SPY"]);
  });

  it("reads an account as a handle, an @handle, a profile address or a DID", () => {
    expect(blueskyActor(" ann ")).toBe("ann.bsky.social");
    expect(blueskyActor("@ann.example.com")).toBe("ann.example.com");
    expect(blueskyActor("https://bsky.app/profile/ann.example.com/post/3k")).toBe("ann.example.com");
    expect(blueskyActor("did:plc:abc")).toBe("did:plc:abc");
    expect(blueskyActor("   ")).toBe("");
  });
});

describe("the Bluesky keys", () => {
  beforeEach(() => {
    refusal = undefined;
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    Element.prototype.scrollIntoView = () => {}; // cmdk keeps the chosen item in sight; jsdom does not scroll
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === "/api/jobs" && init?.method === "POST") return refusal ?? json(job("running"), 201);
        if (path === "/api/jobs/7") return json({ ...job("done"), lines: ["Following ann.bsky.social for posts about any stock."] });
        if (path === "/v1/social-history") return json(input.catalog);
        if (path === "/v1/social-archive?kind=entry") return json(input.archive);
        return json(operations);
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("b follows an account, with any stock when Stocks is empty, and reads Accounts again when the run ends", async () => {
    renderAt("/social/accounts");
    await screen.findByText("ann.bsky.social");
    press("b");
    const form = await screen.findByRole("dialog", { name: "Follow a Bluesky account" });
    fireEvent.change(within(form).getByLabelText("Account"), { target: { value: "carl" } });
    const before = reads("/v1/social-history");
    fireEvent.submit(within(form).getByLabelText("Stocks").closest("form")!);
    await waitFor(() => expect(posted()).toEqual([{ kind: "mantik", command: "bluesky-watch", arguments: "--account carl.bsky.social --any-stock --resume", title: "Following carl.bsky.social" }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(reads("/v1/social-history")).toBeGreaterThan(before));
  });

  it("b follows an account with the stocks listed, sorted", async () => {
    renderAt("/social/accounts");
    await screen.findByText("ann.bsky.social");
    press("b");
    const form = await screen.findByRole("dialog", { name: "Follow a Bluesky account" });
    fireEvent.change(within(form).getByLabelText("Account"), { target: { value: "https://bsky.app/profile/dee.example.com" } });
    fireEvent.change(within(form).getByLabelText("Stocks"), { target: { value: "spy, aapl" } });
    fireEvent.submit(within(form).getByLabelText("Stocks").closest("form")!);
    await waitFor(() => expect(posted()[0].arguments).toBe("--account dee.example.com --symbols AAPL,SPY --resume"));
  });

  it("keeps the form open when the account is empty, a symbol is wrong or the server refuses", async () => {
    renderAt("/social/accounts");
    await screen.findByText("ann.bsky.social");
    press("b");
    const form = await screen.findByRole("dialog", { name: "Follow a Bluesky account" });
    fireEvent.submit(within(form).getByLabelText("Stocks").closest("form")!);
    expect(await within(form).findByRole("alert")).toHaveProperty("textContent", "Type the account's handle.");
    fireEvent.change(within(form).getByLabelText("Account"), { target: { value: "carl" } });
    fireEvent.change(within(form).getByLabelText("Stocks"), { target: { value: "9X" } });
    fireEvent.submit(within(form).getByLabelText("Stocks").closest("form")!);
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toBe('"9X" is not a stock symbol.'));
    fireEvent.change(within(form).getByLabelText("Account"), { target: { value: "car l" } });
    fireEvent.change(within(form).getByLabelText("Stocks"), { target: { value: "" } });
    fireEvent.submit(within(form).getByLabelText("Stocks").closest("form")!);
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toBe("Give a Bluesky handle such as name.bsky.social."));
    refusal = json({ error: "mantik web does not run that command", code: "not_allowed" }, 400);
    fireEvent.change(within(form).getByLabelText("Account"), { target: { value: "carl" } });
    fireEvent.submit(within(form).getByLabelText("Stocks").closest("form")!);
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toBe("Mantik web does not run that command."));
    expect(posted()).toHaveLength(1); // only the refused one reached the server
    expect(screen.getByRole("dialog", { name: "Follow a Bluesky account" })).toBeTruthy();
  });

  it("e changes an account's stocks from the ones it has", async () => {
    renderAt("/social/accounts?row=watch-ann");
    await screen.findByRole("region", { name: "ann.bsky.social" });
    press("e");
    const form = await screen.findByRole("dialog", { name: "Stocks to look for in posts by ann.bsky.social" });
    const stocks = within(form).getByLabelText("Stocks") as HTMLInputElement;
    expect(stocks.value).toBe("AAPL, MSFT");
    fireEvent.change(stocks, { target: { value: "nvda" } });
    fireEvent.submit(stocks.form!);
    await waitFor(() => expect(posted()).toEqual([{ kind: "mantik", command: "bluesky-watch", arguments: "--account did-ann --symbols NVDA", title: "Changing ann.bsky.social" }]));
  });

  it("e with Stocks emptied looks for any stock", async () => {
    renderAt("/social/accounts?row=watch-ann");
    await screen.findByRole("region", { name: "ann.bsky.social" });
    press("e");
    const stocks = (await screen.findByLabelText("Stocks")) as HTMLInputElement;
    fireEvent.change(stocks, { target: { value: "" } });
    fireEvent.submit(stocks.form!);
    await waitFor(() => expect(posted()[0].arguments).toBe("--account did-ann --any-stock"));
  });

  it("a asks first, then looks for any stock; an account that already does says so", async () => {
    renderAt("/social/accounts?row=watch-ann");
    await screen.findByRole("region", { name: "ann.bsky.social" });
    press("a");
    const box = await screen.findByRole("alertdialog");
    expect(within(box).getByText("Look for any stock in posts by ann.bsky.social?")).toBeTruthy();
    expect(within(box).getByText("Mantik will keep its posts that name any listed US stock as $SYMBOL, not only AAPL, MSFT.")).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(posted()).toEqual([{ kind: "mantik", command: "bluesky-watch", arguments: "--account did-ann --any-stock", title: "Changing ann.bsky.social" }]));

    cleanup();
    renderAt("/social/accounts?row=watch-bob");
    await screen.findByRole("region", { name: "bob" });
    press("a");
    await waitFor(() => expect(notice()).toBe("bob already looks for any stock."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(posted()).toHaveLength(1);
  });

  it("p pauses a reading account and resumes a paused one, after asking", async () => {
    renderAt("/social/accounts?row=watch-ann");
    await screen.findByRole("region", { name: "ann.bsky.social" });
    press("p");
    let box = await screen.findByRole("alertdialog");
    expect(within(box).getByText("Pause ann.bsky.social?")).toBeTruthy();
    expect(within(box).getByText("Posts already kept stay.")).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(posted()).toEqual([{ kind: "mantik", command: "bluesky-watch", arguments: "--account did-ann --pause", title: "Pausing ann.bsky.social" }]));

    cleanup();
    renderAt("/social/accounts?row=watch-cy");
    await screen.findByRole("region", { name: "cy.example.com" });
    press("p");
    box = await screen.findByRole("alertdialog");
    expect(within(box).getByText("Resume cy.example.com?")).toBeTruthy();
    press("n");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(posted()).toHaveLength(1); // No starts nothing
    press("p");
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(posted()[1]).toEqual({ kind: "mantik", command: "bluesky-watch", arguments: "--account did-cy --resume", title: "Resuming cy.example.com" }));
  });

  it("e, a and p start nothing on an account that is not a Bluesky account", async () => {
    renderAt("/social/accounts?row=watch-eli");
    await screen.findByRole("region", { name: "eli" });
    press("e");
    await waitFor(() => expect(notice()).toBe("Mantik reads only Bluesky accounts."));
    press("p");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(posted()).toHaveLength(0);
  });

  it("b works from any page and from the palette", async () => {
    renderAt("/system/health");
    await screen.findByText("Market scan");
    press("b");
    expect(await screen.findByRole("dialog", { name: "Follow a Bluesky account" })).toBeTruthy();
    press("Escape");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    press(":");
    const palette = await screen.findByRole("dialog", { name: "What do you want to do?" });
    fireEvent.change(within(palette).getByRole("combobox"), { target: { value: "bluesky" } });
    fireEvent.click(await within(palette).findByRole("option", { name: /Follow a Bluesky account/ }));
    expect(await screen.findByRole("dialog", { name: "Follow a Bluesky account" })).toBeTruthy();
    expect(posted()).toHaveLength(0);
  });

  it("lists b among the app's keys", async () => {
    renderAt("/system/health");
    await screen.findByText("Market scan");
    press("?");
    const box = await screen.findByRole("dialog", { name: "Keys" });
    expect(within(box).getByText("follow a Bluesky account")).toBeTruthy();
  });

  it("o on a post opens its first stock", async () => {
    const router = renderAt("/social/posts?row=0000000000000000000000000000000000000000000000000000000000000004");
    await screen.findByText("started research");
    press("o");
    await waitFor(() => expect(router.state.location.pathname).toBe("/stocks/MSFT"));
  });
});
