import type { domain } from "@/api/types.gen";
import { activityPane, readActivity } from "./activity";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

const toPane = (page: domain.ActivityPage, readAt: Date) => activityPane(page, readAt);

export function ActivitySection(props: SectionProps) {
  return <TableSection path="/v1/activity" read={readActivity} toPane={toPane} {...props} />;
}
