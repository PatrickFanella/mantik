import { Link, useRouter } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { stockLink } from "@/lib/stock";
import { FieldView } from "./FieldView";
import type { Detail } from "./pane";
import { StockLinks } from "./StockLinks";

/** RowDetail shows an opened row: its title, then each record under its heading. */
export function RowDetail({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  // Only a detail with stocks needs the router, so other sections render
  // outside it.
  const router = useRouter({ warn: false });
  return (
    <section aria-label={detail.title}>
      <div className="mb-2 flex items-start gap-2">
        <h2 className="flex-1 font-semibold text-tone-title [overflow-wrap:anywhere]">{detail.title}</h2>
        <CloseButton onClose={onClose} />
      </div>
      {detail.stock && (
        <p className="mb-2">
          <Link {...stockLink(detail.stock)} className="underline underline-offset-2">
            Open {detail.stock}
          </Link>
        </p>
      )}
      {detail.stocks && detail.stocks.length > 0 && router && (
        <p className="mb-2 text-sm">
          <span className="text-tone-dim">Stocks </span>
          <StockLinks symbols={detail.stocks} />
        </p>
      )}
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
