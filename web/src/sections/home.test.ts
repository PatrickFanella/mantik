import { describe, expect, it } from "vitest";
import type { overview } from "@/api/types.gen";
import { builtSection } from "@/layout/tabs";
import { homeModel, placeLink, topLine } from "./home";
import fixture from "./testdata/home.json";

// Go writes the fixture in the UTC zone, and the page writes times in the
// browser's. Node reads TZ again when it changes.
process.env.TZ = "UTC";

const cases = fixture.cases as unknown as { name: string; now: string; overview: overview.Overview; model: unknown }[];

describe("homeModel", () => {
  for (const c of cases) {
    it(`gives the terminal app's words, numbers and tones: ${c.name}`, () => {
      expect(homeModel(c.overview, new Date(c.now))).toEqual(c.model);
    });
  }

  it("covers a market that is open, closed and overnight, an unreadable account and none", () => {
    expect(cases.map((c) => c.name)).toEqual(["open", "closed", "overnight", "unreadable", "no account"]);
    expect(cases.map((c) => homeModel(c.overview, new Date(c.now)).headline[1])).toEqual(["market open", "market closed", "overnight trading", undefined, undefined]);
  });

  it("reads an overview whose lists are null", () => {
    const o = { ...cases[4].overview, attention: null, failed: null, books: null, windows: null, investigations: null, services: null, markets: { quotes: null, movers: null } };
    const m = homeModel(o, new Date());
    expect(m.headline).toEqual([]);
    expect(m.services).toEqual([]);
    expect(m.markets.quotes).toEqual([]);
  });

  it("names the session on the top line even when the account cannot be read", () => {
    const c = cases.find((x) => x.name === "unreadable")!;
    const line = (iso: string) => topLine(homeModel(c.overview, new Date(iso)), c.overview, new Date(iso));
    expect(line("2026-12-14T15:00:00Z")).toEqual(["market open", "⚠ 1"]); // Monday 10:00 in New York
    expect(line("2026-12-13T15:00:00Z")).toEqual(["market closed", "⚠ 1"]);
    const open = cases[0];
    expect(topLine(homeModel(open.overview, new Date(open.now)), open.overview, new Date(open.now))).toEqual(homeModel(open.overview, new Date(open.now)).headline);
  });

  it("is off the pending list: Home refreshes every 15 seconds", () => {
    expect(builtSection("home", "home")).toEqual({ tab: "home", section: "home", everySeconds: 15, actions: [] });
  });
});

describe("placeLink", () => {
  it("finds the section every overview alert names", () => {
    expect(fixture.places.length).toBeGreaterThanOrEqual(5);
    for (const p of fixture.places) expect(placeLink(p), `${p.tab}, ${p.section}`).toBeDefined();
  });

  it("uses the tab's and section's ids, not their titles", () => {
    expect(placeLink({ tab: "Social", section: "Insider filings" })).toEqual({ tab: "social", section: "insider" });
    expect(placeLink({ tab: "Portfolio", section: "Paper book" })).toEqual({ tab: "portfolio", section: "book" });
    expect(placeLink({ tab: "System", section: "Health" })).toEqual({ tab: "system", section: "health" });
  });

  it("opens a tab's first section when the place names no section", () => {
    expect(placeLink({ tab: "Trading", section: "" })).toEqual({ tab: "trading", section: "windows" });
  });

  it("has no link for no place or one the terminal app lacks", () => {
    expect(placeLink(undefined)).toBeUndefined();
    expect(placeLink({ tab: "", section: "" })).toBeUndefined();
    expect(placeLink({ tab: "Nowhere", section: "Health" })).toBeUndefined();
    expect(placeLink({ tab: "System", section: "Nothing" })).toBeUndefined();
  });
});
