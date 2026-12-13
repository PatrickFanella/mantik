import { afterEach, describe, expect, it, vi } from "vitest";
import { stockLink } from "@/lib/stock";
import type { Row } from "@/table/pane";
import { stockActions, stockOf } from "./stock";
import type { ActionContext } from "./types";

const w = stockActions.find((a) => a.key === "w")!;
// ctx is a whole ActionContext whose other parts do nothing.
const ctx = (parts: Partial<ActionContext>): ActionContext => ({ say: vi.fn(), go: vi.fn(), ask: vi.fn(), form: vi.fn(), openRecords: vi.fn(), startJob: vi.fn(), ...parts });
const withStock = (symbol: string): Row => ({ key: "k", cells: [], detail: { title: "t", parts: [], stock: symbol } });

describe("stockOf", () => {
  it("reads a row's symbol from its detail, or from the stock page it links to", () => {
    expect(stockOf(withStock("SPY"))).toBe("SPY");
    expect(stockOf({ key: "k", cells: [], link: stockLink("brk.b") })).toBe("BRK.B");
    expect(stockOf({ key: "k", cells: [], detail: { title: "t", parts: [] } })).toBeUndefined();
    expect(stockOf(undefined)).toBeUndefined();
  });
});

describe("the w action", () => {
  afterEach(() => vi.unstubAllGlobals());
  const post = (watched: boolean) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ symbol: "SPY", watched }), { headers: { "Content-Type": "application/json" } })));

  it("is the terminal app's key and label, and needs a row", () => {
    expect([w.key, w.label, w.needsRow, w.confirm]).toEqual(["w", "watch or unwatch", true, undefined]);
  });

  it("says the stock is on the watchlist, in good tone, and reloads", async () => {
    post(true);
    const say = vi.fn();
    const reload = vi.fn();
    await w.run(ctx({ row: withStock("SPY"), say, reload }));
    expect(say).toHaveBeenCalledWith("SPY is on your watchlist.", "good");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("says the stock is off the watchlist, in plain tone, and reloads", async () => {
    post(false);
    const say = vi.fn();
    const reload = vi.fn();
    await w.run(ctx({ row: withStock("SPY"), say, reload }));
    expect(say).toHaveBeenCalledWith("SPY is off your watchlist.");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("does nothing for a row that is no stock, as the terminal app does", async () => {
    post(true);
    const say = vi.fn();
    await w.run(ctx({ row: { key: "k", cells: [] }, say }));
    expect(say).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("lets a failure reach the page's notice, and does not reload", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "cannot write the watchlist file", code: "unreadable" }), { status: 500 })));
    const reload = vi.fn();
    await expect(w.run(ctx({ row: withStock("SPY"), say: vi.fn(), reload }))).rejects.toThrow("cannot write the watchlist file");
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("the i action", () => {
  const i = stockActions.find((a) => a.key === "i")!;
  const formOf = (c: ActionContext) => vi.mocked(c.form).mock.calls[0][0];

  it("is the terminal app's key and label, and works without a row", () => {
    expect([i.key, i.label, i.needsRow, i.confirm]).toEqual(["i", "investigate", false, undefined]);
    const c = ctx({});
    void i.run(c);
    expect(formOf(c).fields.map((f) => f.value)).toEqual(["", "", "claude"]);
  });

  it("asks about the row's stock", () => {
    const c = ctx({ row: withStock("SPY") });
    void i.run(c);
    expect(formOf(c).fields.map((f) => f.value)).toEqual(["SPY", "", "claude"]);
  });

  it("asks a market scan row's question", () => {
    const row: Row = { key: "pick ACHR", cells: [], detail: { title: "t", parts: [], stock: "ACHR", question: "Up 18.80%. What explains that?" } };
    const c = ctx({ row });
    void i.run(c);
    expect(formOf(c).fields.map((f) => f.value)).toEqual(["ACHR", "Up 18.80%. What explains that?", "claude"]);
  });
});
