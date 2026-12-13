import type { service } from "@/api/types.gen";
import { forwardTrialsPane, trialAdmissionsPane } from "./forwardTrials";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

// Both sections read /v1/forward-trials, each through its own TableSection,
// as the terminal app reads it once for each section. They share a query key,
// so they share the cached answer.
export function ForwardTrialsSection(props: SectionProps) {
  return <TableSection<service.ForwardTrialListing> path="/v1/forward-trials" toPane={forwardTrialsPane} {...props} />;
}

export function TrialAdmissionsSection(props: SectionProps) {
  return <TableSection<service.ForwardTrialListing> path="/v1/forward-trials" toPane={trialAdmissionsPane} {...props} />;
}
