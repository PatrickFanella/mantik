import { afterEach, describe, expect, it } from "vitest";
import { tabs } from "@/layout/tabs";
import { matchChoices, paletteChoices } from "./palette";
import { sectionActions } from "./registry";
import type { Action } from "./types";

const action = (key: string, label: string): Action => ({ key, label, needsRow: false, run: () => {} });

describe("paletteChoices", () => {
  afterEach(() => {
    for (const id of Object.keys(sectionActions)) delete sectionActions[id];
  });

  it("offers every tab and section, built or not, named as the terminal app names them", () => {
    const places = paletteChoices("system", "health").filter((c) => c.kind === "go");
    expect(places).toHaveLength(tabs.flatMap((t) => t.sections).length);
    expect(places[0]).toMatchObject({ title: "Home", hint: "go to", tab: "home", section: "home" });
    expect(places.map((c) => c.title)).toContain("System › Problems");
  });

  it("puts this page's actions first, then other sections' actions, then the places", () => {
    sectionActions["system/health"] = [action("x", "stop this part")];
    sectionActions["runs/jobs"] = [action("x", "stop this run")];
    const choices = paletteChoices("system", "health");
    expect(choices.slice(0, 3).map((c) => [c.title, c.hint])).toEqual([
      ["Stop this part", "this page"],
      ["Stop this run", "Runs › Output"],
      ["Home", "go to"],
    ]);
    expect(new Set(choices.map((c) => c.id)).size).toBe(choices.length);
  });
});

describe("matchChoices", () => {
  const choices = [
    { title: "Research › Notes", hint: "go to" },
    { title: "System › Health", hint: "go to" },
    { title: "Stop this run", hint: "this page" },
    { title: "Stocks › Market scan", hint: "go to" },
    { title: "Start a check", hint: "Stocks › Market scan" },
  ];
  const titles = (typed: string) => matchChoices(choices, typed).map((c) => c.title);

  it("keeps everything when nothing is typed", () => {
    expect(titles("  ")).toEqual(choices.map((c) => c.title));
  });

  it("puts titles that start with what was typed first, then titles with every word, then hints", () => {
    expect(titles("st")).toEqual(["Stop this run", "Stocks › Market scan", "Start a check", "System › Health"]);
    expect(titles("SCAN")).toEqual(["Stocks › Market scan", "Start a check"]);
    expect(titles("market check")).toEqual(["Start a check"]);
    expect(titles("health system")).toEqual(["System › Health"]);
    expect(titles("nothing")).toEqual([]);
  });
});
