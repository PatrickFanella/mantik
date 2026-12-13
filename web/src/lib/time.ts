// Times as the terminal app writes them (internal/cli/tui_style.go), in the
// browser's own time zone.

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** clock writes 15:04:05. */
export function clock(t: Date): string {
  return `${two(t.getHours())}:${two(t.getMinutes())}:${two(t.getSeconds())}`;
}

/** shortTime omits what the reader already knows, like Go's shortTime. */
export function shortTime(t: Date, now: Date = new Date()): string {
  if (Number.isNaN(t.getTime()) || t.getFullYear() < 1900) {
    return "—";
  }
  if (t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth() && t.getDate() === now.getDate()) {
    return clock(t);
  }
  if (t.getFullYear() === now.getFullYear()) {
    return `${t.getDate()} ${months[t.getMonth()]} ${two(t.getHours())}:${two(t.getMinutes())}`;
  }
  return `${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()}`;
}

/** longDate writes 2 Jan 2006. */
export function longDate(t: Date): string {
  return `${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()}`;
}

/** longTime writes 2 Jan 2006 15:04:05, as a record's time is shown. */
export function longTime(t: Date): string {
  return `${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()} ${clock(t)}`;
}

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** longDay writes Mon 2 Jan 2006, 15:04, as a note's date is shown. */
export function longDay(t: Date): string {
  return `${days[t.getDay()]} ${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()}, ${two(t.getHours())}:${two(t.getMinutes())}`;
}

/** ago says how long ago something happened, like Go's ago. */
export function ago(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 2) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h ago`;
  const days = Math.floor(s / 86400);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** unixSeconds is Go's time.Unix() for an RFC 3339 time. */
export function unixSeconds(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

/** weekdayClock writes Mon 15:04, as the terminal app's localClock does. */
export function weekdayClock(t: Date): string {
  return `${days[t.getDay()]} ${two(t.getHours())}:${two(t.getMinutes())}`;
}

/** weekdayTime writes Mon 2 Jan 2006 15:04, as a service's next run is shown. */
export function weekdayTime(t: Date): string {
  return `${days[t.getDay()]} ${t.getDate()} ${months[t.getMonth()]} ${t.getFullYear()} ${two(t.getHours())}:${two(t.getMinutes())}`;
}

/** compareTimes orders two RFC 3339 times as Go's Time.Compare does, down to
 * the nanosecond that a Date cannot hold. */
export function compareTimes(a: string, b: string): number {
  const ms = Date.parse(a.replace(/(\.\d{3})\d+/, "$1")) - Date.parse(b.replace(/(\.\d{3})\d+/, "$1"));
  if (ms !== 0) return Math.sign(ms);
  const rest = (s: string) => (/\.\d{3}(\d+)/.exec(s)?.[1] ?? "").padEnd(6, "0");
  const [x, y] = [rest(a), rest(b)];
  return x < y ? -1 : x > y ? 1 : 0;
}
