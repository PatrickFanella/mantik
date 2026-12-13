// Outside text made safe to show, as words.Plain in internal/words does.

// Go's unicode.IsSpace: the ASCII spaces, NEL and the Z categories.
const spaces = /[\t\n\v\f\r\x85\p{Z}]/gu;
const dropped = /[\p{Cc}\p{Cf}�]/gu;

/** plain turns line breaks and tabs into spaces, drops control and invisible
 * direction characters, and joins the words with single spaces. */
export function plain(s: string): string {
  return s.replace(spaces, " ").replace(dropped, "").split(" ").filter(Boolean).join(" ");
}
