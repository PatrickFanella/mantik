// The sections the web app has built, by "tab/section". sections.json must
// list exactly these (registry.test.ts), and the Go parity test compares
// sections.json with the terminal app.
import type { ComponentType } from "react";
import { ActivitySection } from "./Activity";
import { DataSection } from "./Data";
import { HealthSection } from "./Health";
import { LimitsSection } from "./Limits";
import { ProblemsSection } from "./Problems";
import { AccountsSection, InsiderSection, PostsSection, ResearchStartedSection } from "./Social";
import type { SectionProps } from "./types";

export const sectionViews: Record<string, ComponentType<SectionProps>> = {
  "social/accounts": AccountsSection,
  "social/posts": PostsSection,
  "social/research": ResearchStartedSection,
  "social/insider": InsiderSection,
  "social/limits": LimitsSection,
  "system/health": HealthSection,
  "system/problems": ProblemsSection,
  "system/data": DataSection,
  "system/activity": ActivitySection,
};
