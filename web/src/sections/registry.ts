// The sections the web app has built, by "tab/section". sections.json must
// list exactly these (registry.test.ts), and the Go parity test compares
// sections.json with the terminal app.
import type { ComponentType } from "react";
import { HealthSection } from "./Health";
import { DecisionsSection, GatesSection, IdeasSection, WindowsSection } from "./Trading";
import type { SectionProps } from "./types";

export const sectionViews: Record<string, ComponentType<SectionProps>> = {
  "system/health": HealthSection,
  "trading/windows": WindowsSection,
  "trading/strategies": GatesSection,
  "trading/ideas": IdeasSection,
  "trading/decisions": DecisionsSection,
};
