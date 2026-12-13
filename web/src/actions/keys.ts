// Key names and the app's own keys. The terminal app's handler (key in
// internal/cli/tui.go) matches keys by Bubble Tea's names, and so does the
// web app's, so a section's action keys mean the same in both.

const named: Record<string, string> = {
  Enter: "enter",
  Escape: "esc",
  Backspace: "backspace",
  Tab: "tab",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  PageUp: "pgup",
  PageDown: "pgdown",
  Home: "home",
  End: "end",
};

/** keyName names a key press as Bubble Tea does: "a", "S", "?", " ",
 * "enter", "esc", "shift+tab", "ctrl+k". It is undefined with Alt or Meta
 * held, while a character is being composed, and for a modifier alone. */
export function keyName(e: KeyboardEvent): string | undefined {
  if (e.altKey || e.metaKey || e.isComposing) return undefined;
  const name = named[e.key];
  if (e.ctrlKey) {
    if (e.key.length === 1) return `ctrl+${e.key.toLowerCase()}`;
    return name && `ctrl+${name}`;
  }
  if (name) return e.shiftKey ? `shift+${name}` : name;
  return e.key.length === 1 ? e.key : undefined; // Shift is in the character: "S", "?"
}

/** appKeys are the app's own keys, as ? lists them, after a section's
 * actions in the order the handler tries them. #378 adds the movement keys. */
export const appKeys: [keys: string, meaning: string][] = [
  [":  ctrl+k  ctrl+p", "do anything: go somewhere or run an action"],
  ["/", "filter the list"],
  ["?", "show these keys"],
  ["esc", "close a box or a menu"],
];

const nonText = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

/** isTextField reports whether keys typed at target are text: no single key
 * acts there, as none does while the terminal app's filter is open. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !nonText.has(target.type);
}

/** isControl reports whether Enter and Space press target, a button or a
 * link, so the key handler leaves those two keys to it. */
export function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, a[href], summary, [role=button], [role=link], [role=menuitem]") !== null;
}

/** layerOpen reports whether a dialog or a menu is open. It handles its own
 * keys, as the terminal app's open box does. */
export function layerOpen(target: EventTarget | null): boolean {
  const layer = "[role=dialog], [role=alertdialog], [role=menu]";
  if (target instanceof Element && target.closest(layer)) return true;
  return document.querySelector(`:is(${layer})[data-state=open]`) !== null;
}

/** focusFilter puts the caret at the end of the section's filter, as / does
 * in the terminal app. It reports false when the section has no filter. */
export function focusFilter(): boolean {
  const input = document.querySelector<HTMLInputElement>("input[data-section-filter]");
  if (!input) return false;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  return true;
}
