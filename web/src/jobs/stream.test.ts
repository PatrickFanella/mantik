import { describe, expect, it } from "vitest";
import { applyOutput, nothingYet, type Streamed } from "./stream";

const shown = (s: Streamed) => s.lines;

describe("applyOutput", () => {
  it("keeps the first `from` lines and adds the new ones", () => {
    let held = applyOutput(nothingYet, 0, ["one", "tw"]);
    expect(shown(held)).toEqual(["one", "tw"]);
    held = applyOutput(held, 1, ["two", "three"]); // the unfinished line is sent again, whole
    expect(shown(held)).toEqual(["one", "two", "three"]);
    held = applyOutput(held, 3, ["four"]);
    expect(shown(held)).toEqual(["one", "two", "three", "four"]);
    expect(held.size).toBe("one two three four ".length);
  });

  it("starts over when the server sends from 0, as when it dropped lines this page had not been sent", () => {
    const held = applyOutput(nothingYet, 0, ["a", "b", "c"]);
    expect(shown(applyOutput(held, 0, ["x", "y"]))).toEqual(["x", "y"]);
  });

  it("drops the oldest lines past its limit, as the server does, and counts lines from the stream's start", () => {
    let held = applyOutput(nothingYet, 0, ["aaaa", "bbbb", "cccc"], 10); // 15 characters, 10 allowed
    expect(shown(held)).toEqual(["bbbb", "cccc"]);
    expect(held.base).toBe(1);
    // Line 2 (the stream's count) is the page's second line now.
    held = applyOutput(held, 2, ["cccc!", "dddd"], 12);
    expect(shown(held)).toEqual(["cccc!", "dddd"]);
    expect(held.base).toBe(2);
    // A line the page has dropped already is redrawn: the event replaces what is held.
    held = applyOutput(held, 1, ["redrawn"], 100);
    expect(shown(held)).toEqual(["redrawn"]);
    expect(held.base).toBe(1);
  });

  it("keeps the newest line even when it alone is over the limit", () => {
    expect(shown(applyOutput(nothingYet, 0, ["short", "a very long line"], 5))).toEqual(["a very long line"]);
  });
});
