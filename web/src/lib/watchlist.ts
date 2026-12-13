// The watchlist is a file on the host that the terminal app also reads and
// writes. mantik web serves it as /api/watchlist.
import { browser, readService, ServiceError } from "./api";

/** readWatchlist lists the watched stocks. */
export async function readWatchlist(signal?: AbortSignal): Promise<string[]> {
  const answer = await readService<{ symbols: string[] | null }>("/api/watchlist", signal);
  return answer.symbols ?? [];
}

/** toggleWatch watches a stock that is not on the watchlist and unwatches one
 * that is, as the terminal app's w does. It says whether the stock is on the
 * watchlist now. */
export async function toggleWatch(symbol: string): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ symbol }),
    });
  } catch {
    throw new ServiceError("mantik web cannot be reached.");
  }
  const body = (await res.json().catch(() => undefined)) as { watched?: boolean; error?: string; code?: string } | undefined;
  if (!res.ok) {
    if (res.status === 401 && body?.code === "sign_in_required") {
      browser.signIn();
      throw new ServiceError("The session has ended. Sign in again.", res.status, body.code);
    }
    throw new ServiceError(body?.error ?? `mantik web failed with HTTP status ${res.status}.`, res.status, body?.code, body?.error);
  }
  if (typeof body?.watched !== "boolean") throw new ServiceError("mantik web's answer could not be read; is it an older version?");
  return body.watched;
}
