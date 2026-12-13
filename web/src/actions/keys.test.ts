import { describe, expect, it } from "vitest";
import { isControl, isTextField, keyName, oneStock } from "./keys";

const press = (key: string, mods: KeyboardEventInit = {}) => keyName(new KeyboardEvent("keydown", { key, ...mods }));

describe("keyName", () => {
  it("names keys as Bubble Tea does", () => {
    expect(press("x")).toBe("x");
    expect(press("S", { shiftKey: true })).toBe("S");
    expect(press("?", { shiftKey: true })).toBe("?");
    expect(press(":", { shiftKey: true })).toBe(":");
    expect(press(" ")).toBe(" ");
    expect(press("Enter")).toBe("enter");
    expect(press("Escape")).toBe("esc");
    expect(press("ArrowDown")).toBe("down");
    expect(press("PageUp")).toBe("pgup");
    expect(press("Tab", { shiftKey: true })).toBe("shift+tab");
    expect(press("ArrowUp", { shiftKey: true })).toBe("shift+up");
    expect(press("k", { ctrlKey: true })).toBe("ctrl+k");
    expect(press("P", { ctrlKey: true, shiftKey: true })).toBe("ctrl+p");
  });

  it("names nothing with Alt or Meta held, while composing, or for a modifier alone", () => {
    expect(press("x", { altKey: true })).toBeUndefined();
    expect(press("k", { metaKey: true })).toBeUndefined();
    expect(press("x", { isComposing: true })).toBeUndefined();
    expect(press("Shift", { shiftKey: true })).toBeUndefined();
    expect(press("Control", { ctrlKey: true })).toBeUndefined();
  });
});

describe("isTextField and isControl", () => {
  it("tells text fields from controls", () => {
    const el = (html: string) => {
      const div = document.createElement("div");
      div.innerHTML = html;
      return div.firstElementChild;
    };
    expect(isTextField(el(`<input type="search">`))).toBe(true);
    expect(isTextField(el(`<input>`))).toBe(true);
    expect(isTextField(el(`<textarea></textarea>`))).toBe(true);
    expect(isTextField(el(`<select></select>`))).toBe(true);
    expect(isTextField(el(`<input type="checkbox">`))).toBe(false);
    expect(isTextField(el(`<button>Go</button>`))).toBe(false);
    expect(isTextField(document.body)).toBe(false);
    expect(isControl(el(`<button>Go</button>`))).toBe(true);
    expect(isControl(el(`<a href="/x">Go</a>`))).toBe(true);
    expect(isControl(el(`<tr tabindex="0"></tr>`))).toBe(false);
  });
});

describe("oneStock", () => {
  it("reads one symbol as the terminal app's oneStock does", () => {
    expect(oneStock("achr")).toEqual({ symbol: "ACHR" });
    expect(oneStock(" $brk.b ")).toEqual({ symbol: "BRK.B" });
    expect(oneStock("spy, SPY")).toEqual({ symbol: "SPY" }); // the same symbol twice is one
    expect(oneStock("")).toEqual({ error: "Type one stock symbol, for example AAPL." });
    expect(oneStock("spy qqq")).toEqual({ error: "Type one stock symbol, for example AAPL." });
    expect(oneStock("1abc")).toEqual({ error: "“1ABC” is not a stock symbol." });
    expect(oneStock("$")).toEqual({ error: "“$” is not a stock symbol." });
    expect(oneStock("ABCDEFGHIJKLMNOPQ")).toEqual({ error: "“ABCDEFGHIJKLMNOPQ” is not a stock symbol." });
  });
});
