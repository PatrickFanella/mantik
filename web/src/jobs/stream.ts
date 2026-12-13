// Following a running run's output over server-sent events: GET
// /api/jobs/{id}/events (internal/web/jobstream.go), which sends each line
// once, as the run writes it.
//
// The server sends `output` events, each saying "keep the first `from` lines
// you hold, then add `lines`" (a line that was still being written, or that a
// progress bar redrew, is sent again in full), and an `end` event when the run
// has ended. A run keeps only its newest 256 KiB, so this keeps the same: the
// oldest lines go once the page holds more than that.
import { useEffect, useState } from "react";

/** MaxOutput is internal/hostjob's MaxOutput: how much output is kept. */
export const MaxOutput = 256 << 10;

/** Streamed is the output the page holds. base is how many lines were dropped
 * from its top, because the server counts lines from the start of the stream. */
export interface Streamed {
  lines: string[];
  base: number;
  /** size is the characters held, a line break counting for one. */
  size: number;
}

export const nothingYet: Streamed = { lines: [], base: 0, size: 0 };

const sizeOf = (lines: string[]) => lines.reduce((n, line) => n + line.length + 1, 0);

/** applyOutput applies one output event: it keeps the first `from` lines of
 * the stream, adds `lines`, and drops the oldest lines beyond max. */
export function applyOutput(held: Streamed, from: number, add: string[], max = MaxOutput): Streamed {
  let { base } = held;
  let lines: string[];
  if (from < base) {
    // The server redraws a line this page already dropped: what it holds is
    // all newer than that, so the event replaces it.
    lines = add;
    base = from;
  } else {
    lines = held.lines.slice(0, Math.min(held.lines.length, from - base)).concat(add);
  }
  let size = sizeOf(lines);
  let drop = 0;
  while (size > max && drop < lines.length - 1) size -= lines[drop++].length + 1;
  if (drop > 0) {
    lines = lines.slice(drop);
    base += drop;
  }
  return { lines, base, size };
}

/** Stream is what useOutputStream reports. */
export interface Stream {
  /** held is the output so far; undefined until the first event arrives. */
  held: Streamed | undefined;
  /** dropped says the stream failed or could not be opened, so the page
   * should read the run once instead. */
  dropped: boolean;
  /** reconnect clears a drop and opens the stream again. */
  reconnect: () => void;
}

/** useOutputStream follows the stream at path while path is given. Giving
 * undefined, or the stream dropping, closes it. When the run ends, the server
 * ends the stream and this closes it, so the browser does not reconnect on its
 * own; a stream that fails is not retried either (see reconnect). */
export function useOutputStream(path: string | undefined): Stream {
  const [held, setHeld] = useState<Streamed>();
  const [dropped, setDropped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (path === undefined || typeof EventSource === "undefined") return;
    const source = new EventSource(path);
    source.addEventListener("output", (e) => {
      try {
        const event = JSON.parse((e as MessageEvent<string>).data) as { from: number; lines: string[] };
        setHeld((was) => applyOutput(was ?? nothingYet, event.from, event.lines));
      } catch {
        source.close();
        setDropped(true);
      }
    });
    source.addEventListener("end", () => source.close());
    source.onerror = () => {
      source.close();
      setDropped(true);
    };
    return () => source.close();
  }, [path, attempt]);
  return {
    held,
    // A browser without EventSource never has a stream to follow.
    dropped: dropped || (path !== undefined && typeof EventSource === "undefined"),
    reconnect: () => {
      setDropped(false);
      setAttempt((n) => n + 1);
    },
  };
}
