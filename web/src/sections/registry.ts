// The sections the web app has built, by "tab/section". sections.json must
// list exactly these (registry.test.ts), and the Go parity test compares
// sections.json with the terminal app.
import type { ComponentType } from "react";
import { HealthSection } from "./Health";
import { OpenedSection, RecordListsSection } from "./Records";
import type { SectionProps } from "./types";

export const sectionViews: Record<string, ComponentType<SectionProps>> = {
  "system/health": HealthSection,
  "records/lists": RecordListsSection,
  "records/list": OpenedSection,
};
