// A note's plain text, one block per line: headings, paragraphs, bullets and
// numbered facts. The browser wraps the lines.
import type { NoteLine } from "./pane";

export function NoteView({ lines }: { lines: NoteLine[] }) {
  return (
    <div className="space-y-1 text-sm">
      {lines.map((line, i) => {
        switch (line.kind) {
          case "heading":
            return (
              <h4 key={i} className="mt-3 font-semibold tracking-wide text-tone-title uppercase">
                {line.text}
              </h4>
            );
          case "meta":
            return (
              <p key={i} className="text-tone-dim">
                {line.text}
              </p>
            );
          case "bullet":
            return (
              <p key={i} className="pl-4 -indent-4 [overflow-wrap:anywhere]">
                • {line.text}
              </p>
            );
          case "item":
            return (
              <p key={i} className="pl-6 -indent-4 [overflow-wrap:anywhere]">
                {line.text}
              </p>
            );
          default:
            return (
              <p key={i} className="[overflow-wrap:anywhere]">
                {line.text}
              </p>
            );
        }
      })}
    </div>
  );
}
