import { servicesPane, type Unit } from "./services";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

export function ServicesSection(props: SectionProps) {
  return <TableSection<Unit[]> path="/api/services" toPane={servicesPane} {...props} />;
}
