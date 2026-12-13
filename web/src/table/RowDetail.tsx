import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldView } from "./FieldView";
import type { Detail } from "./pane";

/** RowDetail shows an opened row: its title, then each record under its
 * heading. menu, when given, sits beside Close. */
export function RowDetail({ detail, onClose, menu }: { detail: Detail; onClose: () => void; menu?: ReactNode }) {
  return (
    <section aria-label={detail.title}>
      <div className="mb-2 flex items-start gap-2">
        <h2 className="flex-1 font-semibold text-tone-title [overflow-wrap:anywhere]">{detail.title}</h2>
        {menu}
        <CloseButton onClose={onClose} />
      </div>
      {detail.parts.map((part, i) => (
        <div key={i} className={i > 0 ? "mt-3" : undefined}>
          {part.heading && <h3 className="mb-1 font-semibold text-tone-title">{part.heading}</h3>}
          <FieldView value={part.value} />
        </div>
      ))}
    </section>
  );
}

export function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close the row">
      <X aria-hidden />
      Close
    </Button>
  );
}
