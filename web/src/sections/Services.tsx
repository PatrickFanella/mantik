import { servicesPane, servicesPath, type Unit } from "./services";
import { TableSection } from "./TableSection";
import type { SectionProps } from "./types";

export function ServicesSection(props: SectionProps) {
  return <TableSection<Unit[]> path={servicesPath} toPane={servicesPane} {...props} />;
}
