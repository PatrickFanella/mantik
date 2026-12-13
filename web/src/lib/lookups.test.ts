import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookups, lookUp } from "./lookups";

describe("the looked-up stocks", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("starts empty and lists stocks oldest first, each once", () => {
    expect(lookups()).toEqual([]);
    lookUp("GME");
    lookUp("AAPL");
    lookUp("GME");
    expect(lookups()).toEqual(["GME", "AAPL"]);
  });

  it("returns the same array until the list changes", () => {
    lookUp("GME");
    const first = lookups();
    expect(lookups()).toBe(first);
    lookUp("GME");
    expect(lookups()).toBe(first);
    lookUp("AAPL");
    expect(lookups()).not.toBe(first);
  });

  it("keeps them in this tab's session, so a reload keeps them", () => {
    lookUp("GME");
    expect(JSON.parse(sessionStorage.getItem("mantik.lookups")!)).toEqual(["GME"]);
    sessionStorage.setItem("mantik.lookups", JSON.stringify(["TSLA"]));
    expect(lookups()).toEqual(["TSLA"]);
  });

  it("ignores what is not a stock symbol", () => {
    for (const bad of ["", "gme", "$GME", "GME,AAPL", "A".repeat(17), "1ABC"]) lookUp(bad);
    expect(lookups()).toEqual([]);
  });

  it("reads a damaged session as empty, and keeps only symbols from it", () => {
    sessionStorage.setItem("mantik.lookups", "not json");
    expect(lookups()).toEqual([]);
    sessionStorage.setItem("mantik.lookups", JSON.stringify(["GME", 7, "bad symbol", "GME", "AAPL"]));
    expect(lookups()).toEqual(["GME", "AAPL"]);
  });

  it("works without session storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("refused");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    expect(lookups()).toEqual([]);
    expect(() => lookUp("GME")).not.toThrow();
  });
});
