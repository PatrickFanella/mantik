import { afterEach, describe, expect, it, vi } from "vitest";
import { browser, ServiceError } from "./api";
import { readWatchlist, toggleWatch } from "./watchlist";

function answer(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })));
}

describe("the watchlist routes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads the watched stocks", async () => {
    answer(200, { symbols: ["AAPL", "NVDA"] });
    await expect(readWatchlist()).resolves.toEqual(["AAPL", "NVDA"]);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/watchlist");
    answer(200, { symbols: null });
    await expect(readWatchlist()).resolves.toEqual([]);
  });

  it("posts the symbol as JSON and says whether the stock is watched now", async () => {
    answer(200, { symbol: "AAPL", watched: true });
    await expect(toggleWatch("AAPL")).resolves.toBe(true);
    const [path, init] = vi.mocked(fetch).mock.calls[0];
    expect(path).toBe("/api/watchlist");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(init?.body).toBe('{"symbol":"AAPL"}');
    answer(200, { symbol: "AAPL", watched: false });
    await expect(toggleWatch("AAPL")).resolves.toBe(false);
  });

  it("says why a change failed, in the server's words", async () => {
    answer(500, { error: "cannot read the watchlist file", code: "unreadable" });
    await expect(toggleWatch("AAPL")).rejects.toThrow("cannot read the watchlist file");
    answer(400, { error: "send one stock symbol", code: "bad_symbol" });
    await expect(toggleWatch("aapl")).rejects.toThrow(ServiceError);
    answer(502, "not json");
    await expect(toggleWatch("AAPL")).rejects.toThrow("mantik web failed with HTTP status 502.");
  });

  it("sends the browser to the sign-in page when the session has ended", async () => {
    const signIn = vi.spyOn(browser, "signIn").mockImplementation(() => {});
    answer(401, { error: "sign in first", code: "sign_in_required" });
    await expect(toggleWatch("AAPL")).rejects.toThrow("The session has ended. Sign in again.");
    expect(signIn).toHaveBeenCalledOnce();
  });

  it("refuses an answer without the new state", async () => {
    answer(200, { symbol: "AAPL" });
    await expect(toggleWatch("AAPL")).rejects.toThrow("older version");
  });

  it("says when mantik web cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("failed"))));
    await expect(toggleWatch("AAPL")).rejects.toThrow("mantik web cannot be reached.");
  });
});
