import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readService } from "@/lib/api";
import { stockLink } from "@/lib/stock";
import { FieldView } from "./FieldView";
import { LogLines } from "./LogLines";
import { NoteView } from "./NoteView";
import type { Detail, Part } from "./pane";
import { StockLinks } from "./StockLinks";

/** RowDetail shows an opened row: its title, then each part under its heading. */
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
      {detail.facts && (
        <div className="text-sm">
          {detail.facts.map(([label, text]) => (
            <div key={label} className="grid grid-cols-[7rem_1fr] sm:grid-cols-[minmax(6rem,11rem)_1fr] gap-x-3 py-px">
              <span className="text-tone-dim">{label}</span>
              <span className="[overflow-wrap:anywhere]">{text}</span>
            </div>
          ))}
        </div>
      )}
      <Parts parts={detail.parts} first={!detail.facts} />
      {detail.read && <ReadParts read={detail.read} first={detail.parts.length === 0 && !detail.facts} />}
      {detail.log && <LogLines key={detail.log.path} heading={detail.log.heading} path={detail.log.path} />}
    </section>
  );
}

function Parts({ parts, first = true }: { parts: Part[]; first?: boolean }) {
  return parts.map((part, i) => (
    <div key={i} className={i > 0 || !first ? "mt-3" : undefined}>
      {part.heading && <h3 className="mb-1 font-semibold text-tone-title">{part.heading}</h3>}
      <PartView part={part} />
    </div>
  ));
}

function PartView({ part }: { part: Part }) {
  if ("lines" in part) return <NoteView lines={part.lines} />;
  if ("facts" in part) {
    return (
      <div className="text-sm">
        {part.facts.map(([label, text], i) => (
          <div key={i} className="grid grid-cols-[7rem_1fr] sm:grid-cols-[minmax(6rem,11rem)_1fr] gap-x-3 py-px">
            <span className="text-tone-dim [overflow-wrap:anywhere]">{label}</span>
            <span className="[overflow-wrap:anywhere]">{text}</span>
          </div>
        ))}
      </div>
    );
  }
  return <FieldView value={part.value} />;
}

// A record a row's own route answers is read once, when the row opens.
function ReadParts({ read, first }: { read: NonNullable<Detail["read"]>; first: boolean }) {
  const query = useQuery({ queryKey: [read.path], queryFn: ({ signal }) => readService<unknown>(read.path, signal), retry: false, staleTime: 60_000 });
  if (query.error) {
    return (
      <div className="space-y-2">
        <p className="text-tone-bad">{query.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (query.data === undefined) return <p className="text-tone-dim">Reading…</p>;
  return <Parts parts={read.toParts(query.data)} first={first} />;
}

export function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close the row">
      <X aria-hidden />
      Close
    </Button>
  );
}
