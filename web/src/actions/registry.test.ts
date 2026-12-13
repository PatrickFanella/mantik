// The registry and web/src/sections.json must agree, so an action is added in
// both places or the tests fail. TestWebSectionsManifest in internal/cli then
// compares sections.json with the terminal app.
import { describe, expect, it } from "vitest";
import { builtSections } from "@/layout/tabs";
import { sectionActions } from "./registry";

describe("the action registry", () => {
  it("has, for every built section, the action keys sections.json lists, in its order", () => {
    for (const s of builtSections) {
      expect({ section: `${s.tab}/${s.section}`, keys: (sectionActions[`${s.tab}/${s.section}`] ?? []).map((a) => a.key) }).toEqual({
        section: `${s.tab}/${s.section}`,
        keys: s.actions,
      });
    }
  });

  it("has actions only for sections the web app has built", () => {
    const built = builtSections.map((s) => `${s.tab}/${s.section}`);
    for (const id of Object.keys(sectionActions)) expect(built).toContain(id);
  });

  it("gives each action a label", () => {
    for (const actions of Object.values(sectionActions)) {
      for (const a of actions) expect(a.label).toMatch(/^[a-z]/);
    }
  });
});
