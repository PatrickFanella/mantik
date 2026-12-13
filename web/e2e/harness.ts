// The harness every browser flow uses: a fake Mantik service, a real `mantik
// web` in front of it, and helpers to sign in and to look for the service
// token in what the browser received.
//
// Nothing here touches the real service, its token, or the owner's sign-in
// key. Each worker gets a temporary home directory (so `mantik web` keeps its
// sign-in key there, not under ~/.local), a random token, and free ports.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test as base, type Page, type Response } from "@playwright/test";

const run = promisify(execFile);

/** mantikBinary is the built `mantik`, from MANTIK_BIN or `make web-e2e`'s bin/mantik. */
function mantikBinary(): string {
  const path = process.env.MANTIK_BIN ?? resolve(import.meta.dirname, "../../bin/mantik");
  if (!existsSync(path)) throw new Error(`no mantik binary at ${path}; run make web-e2e (it builds one) or set MANTIK_BIN`);
  return path;
}

/** fixture reads a JSON file of the web app's test data, e.g. "sections/testdata/operations.json". */
export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(import.meta.dirname, "../src", name), "utf8"));
}

export interface ServiceRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
}

/** FakeService answers the service routes a flow needs, from fixtures, and
 * refuses any request that does not carry the bearer token. */
export class FakeService {
  readonly requests: ServiceRequest[] = [];
  private readonly routes = new Map<string, unknown>();
  private readonly server: http.Server;

  private constructor(private readonly token: string) {
    this.server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://fake");
      this.requests.push({ method: req.method ?? "", path: url.pathname + url.search, headers: req.headers });
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${this.token}`) return send(401, { error: "unauthorized", code: "unauthorized" });
      if (req.method !== "GET") return send(405, { error: "method not allowed", code: "method_not_allowed" });
      if (!this.routes.has(url.pathname)) return send(404, { error: "not found", code: "not_found" });
      send(200, this.routes.get(url.pathname));
    });
  }

  static async start(token: string): Promise<FakeService> {
    const service = new FakeService(token);
    await new Promise<void>((done, fail) => {
      service.server.once("error", fail);
      service.server.listen(0, "127.0.0.1", done);
    });
    return service;
  }

  /** route makes GET path answer 200 with body (as JSON). */
  route(path: string, body: unknown): this {
    this.routes.set(path, body);
    return this;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((done) => this.server.close(() => done()));
  }
}

/** Harness is one worker's mantik web, its fake service and its secrets. */
export interface Harness {
  /** url is where the browser reaches mantik web. */
  url: string;
  /** token is the service token mantik web adds; it must never reach a browser. */
  token: string;
  service: FakeService;
  /** log is everything mantik web has written to standard error so far. */
  log(): string;
  /** signInLink runs `mantik web link` and returns the one-time link it prints. */
  signInLink(): Promise<string>;
}

async function startHarness(): Promise<{ harness: Harness; stop: () => Promise<void> }> {
  const bin = mantikBinary();
  const token = randomBytes(24).toString("hex");
  const home = await mkdtemp(join(tmpdir(), "mantik-web-e2e-"));
  const service = await FakeService.start(token);
  service.route("/v1/operations", fixture("sections/testdata/operations.json"));

  // Only what mantik web needs: a bare environment, so nothing of the
  // developer's own Mantik settings (token, state directory, web URL) leaks in.
  await mkdir(join(home, "deploy"));
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: home,
    MANTIK_API_TOKEN: token,
    MANTIK_STATE_DIR: join(home, "deploy"),
  };

  const child: ChildProcess = spawn(bin, ["web", "--addr", "127.0.0.1:0", "--api-url", service.url], { env, stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  const listening = new Promise<string>((found, fail) => {
    const timer = setTimeout(() => fail(new Error(`mantik web did not report its address in 15 s:\n${log}`)), 15_000);
    child.once("exit", (code) => {
      clearTimeout(timer);
      fail(new Error(`mantik web exited with ${code} before it was listening:\n${log}`));
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      log += chunk.toString();
      const match = /msg="mantik web listening" url=(http:\/\/\S+)/.exec(log);
      if (match) {
        clearTimeout(timer);
        found(match[1]);
      }
    });
  });

  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGINT");
      const killer = setTimeout(() => child.kill("SIGKILL"), 8_000);
      await exited;
      clearTimeout(killer);
    }
    await service.stop();
    await rm(home, { recursive: true, force: true });
  };

  let url: string;
  try {
    url = await listening;
  } catch (err) {
    await stop();
    throw err;
  }
  const harness: Harness = {
    url,
    token,
    service,
    log: () => log,
    signInLink: async () => (await run(bin, ["web", "link", "--url", url, "--for", "5m"], { env })).stdout.trim(),
  };
  return { harness, stop };
}

/** Captured is one response the browser received. */
export interface Captured {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** watchResponses records every response the page receives, with its headers
 * and body, so a flow can search them. Call done() before reading all. */
export function watchResponses(page: Page) {
  const pending: Promise<void>[] = [];
  const all: Captured[] = [];
  page.on("response", (res: Response) => {
    pending.push(
      (async () => {
        // A redirect has no body to read.
        const body = await res.body().catch(() => Buffer.alloc(0));
        all.push({ url: res.url(), status: res.status(), headers: await res.allHeaders(), body: body.toString("latin1") });
      })(),
    );
  });
  return {
    all,
    done: async () => {
      await Promise.all(pending);
      return all;
    },
  };
}

/** expectNoToken fails when the service token appears in any captured
 * response (URL, headers or body), in the page, in the browser's cookies, or
 * in mantik web's log. */
export async function expectNoToken(harness: Harness, captured: Captured[], page?: Page) {
  const { token } = harness;
  for (const c of captured) {
    expect(c.url, c.url).not.toContain(token);
    expect(JSON.stringify(c.headers), `headers of ${c.url}`).not.toContain(token);
    expect(c.body, `body of ${c.url}`).not.toContain(token);
  }
  if (page) {
    expect(await page.content(), "page content").not.toContain(token);
    expect(JSON.stringify(await page.context().cookies()), "cookies").not.toContain(token);
  }
  expect(harness.log(), "mantik web's log").not.toContain(token);
}

/** signIn signs the page in through the real flow: the one-time link from
 * `mantik web link`, then the Sign in button. It ends on Home. */
export async function signIn(page: Page, harness: Harness) {
  await page.goto(await harness.signInLink());
  await expect(page.getByRole("heading", { name: "Mantik" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${harness.url}/home/home`);
  await expect(page.getByRole("navigation", { name: "Tabs" })).toBeVisible();
}

/** test is Playwright's test with a `harness` (one per worker) and a
 * `baseURL` that points at it. */
export const test = base.extend<{ baseURL: string }, { harness: Harness }>({
  harness: [
    // Playwright requires a destructuring pattern here, even an empty one. The
    // callback is called `provide`, not Playwright's usual `use`, so the
    // React hooks lint rule does not take it for a hook.
    // eslint-disable-next-line no-empty-pattern
    async ({}, provide) => {
      const { harness, stop } = await startHarness();
      try {
        await provide(harness);
      } finally {
        await stop();
      }
    },
    { scope: "worker" },
  ],
  baseURL: async ({ harness }, provide) => {
    await provide(harness.url);
  },
});

export { expect };
