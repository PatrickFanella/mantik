// The sections the web app has built, by "tab/section". sections.json must
// list exactly these (registry.test.ts), and the Go parity test compares
// sections.json with the terminal app.
import type { ComponentType } from "react";
import { BriefsSection } from "./Briefs";
import { HealthSection } from "./Health";
import { InvestigationsSection } from "./Investigations";
import type { SectionProps } from "./types";

export const sectionViews: Record<string, ComponentType<SectionProps>> = {
  "research/notes": InvestigationsSection,
  "research/briefs": BriefsSection,
  "system/health": HealthSection,
};
