import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const answers: Record<string, unknown> = {
  "/api/record-lists": {
    lists: [
      { title: "Research cases", path: "/v1/cases" },
      { title: "Recorded problems", path: "/v1/exceptions?limit=100" },
      { title: "Service status", path: "/v1/status" },
    ],
  },
  "/v1/cases": {
    capacity: 10,
    routing: [
      { case_id: "case-a", kind: "news", state: "open", title: "First", opened_at: "2026-12-01T00:00:00Z" },
      { case_id: "case-b", kind: "filing", state: "resolved", title: "Second", opened_at: "2026-12-02T00:00:00Z" },
      { case_id: "case-c", kind: "news", state: "failed", title: "Third", opened_at: "2026-12-03T00:00:00Z" },
    ],
  },
  "/v1/exceptions?limit=100": { items: [{ id: "e-1", state: "open" }, { id: "e-2", state: "resolved" }] },
  "/v1/status": { status: "ready", version: "v0.1.26", checks: { storage: "ok" } },
};

function serve(extra: Record<string, unknown> = {}) {
  const table = { ...answers, ...extra };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => (path in table ? json(table[path]) : json({ error: "no such route" }, 404))),
  );
}

const requested = () => vi.mocked(fetch).mock.calls.map((c) => c[0]);

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}
const href = (router: ReturnType<typeof makeRouter>) => router.state.location.href;

describe("Records", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {}); // jsdom has no scrolling; the router resets it on navigation
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("All records", () => {
    it("lists the catalogues the web server serves, in its words", async () => {
      serve();
      renderAt("/records");
      expect(await screen.findByText("Research cases")).toBeTruthy();
      expect(requested()).toEqual(["/api/record-lists"]);
      expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Records", "Service path", "Actions"]); // the last is each row's menu
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.map((r) => within(r).getAllByRole("cell").slice(0, 2).map((c) => c.textContent))).toEqual([
        ["Research cases", "/v1/cases"],
        ["Recorded problems", "/v1/exceptions?limit=100"],
        ["Service status", "/v1/status"],
      ]);
      expect(screen.getByText("3 rows")).toBeTruthy();
    });

    it("opens a catalogue under Opened, with the path in the URL, and Back returns", async () => {
      serve();
      const router = renderAt("/records/lists");
      fireEvent.click(await screen.findByText("Recorded problems"));
      await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fexceptions%3Flimit%3D100"));
      expect(await screen.findByText("e-2")).toBeTruthy();
      expect(requested()).toContain("/v1/exceptions?limit=100");
      router.history.back();
      expect(await screen.findByText("Research cases")).toBeTruthy();
      expect(href(router)).toBe("/records/lists");
    });

    it("opens a catalogue with Enter on the row under the cursor", async () => {
      serve();
      const router = renderAt("/records/lists");
      const row = (await screen.findByText("Recorded problems")).closest("tr")!;
      row.focus();
      await waitFor(() => expect(row.dataset.cursor).toBeDefined());
      fireEvent.keyDown(row, { key: "Enter" });
      await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fexceptions%3Flimit%3D100"));
    });

    it("filters by the title or the path", async () => {
      serve();
      renderAt("/records/lists?q=status");
      expect(await screen.findByText("Service status")).toBeTruthy();
      expect(screen.queryByText("Research cases")).toBeNull();
    });

    it("says so when the server's list is empty", async () => {
      serve({ "/api/record-lists": { lists: null } });
      renderAt("/records/lists");
      expect(await screen.findByText("The web app has no record lists.")).toBeTruthy();
    });
  });

  describe("Opened", () => {
    it("waits for a path, and links to All records", async () => {
      serve();
      renderAt("/records/list");
      expect(await screen.findByText(/Open a list from/)).toBeTruthy();
      expect(within(screen.getByText(/Open a list from/)).getByRole("link", { name: "All records" }).getAttribute("href")).toBe("/records/lists");
      expect(requested()).toEqual([]);
    });

    it("shows the largest list with guessed columns and the rest of the answer as a row", async () => {
      serve();
      renderAt("/records/list?path=%2Fv1%2Fcases");
      expect(await screen.findByText("case-b")).toBeTruthy();
      expect(requested()).toEqual(["/v1/cases"]);
      expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["case id", "kind", "state", "title", "opened at"]);
      // The service's order, not reversed: Opened does not sort newest first.
      expect(screen.getAllByRole("row").slice(1).map((r) => r.getAttribute("data-key"))).toEqual(["case-a", "case-b", "case-c", "everything else"]);
      const failed = screen.getByText("failed");
      expect(failed.className).toContain("text-tone-bad");
      expect(screen.getByText("routing")).toBeTruthy(); // the list's name, as the terminal app's head line says it
      expect(screen.getByText("4 rows")).toBeTruthy();
    });

    it("opens any item in the field viewer, and keeps it in the URL", async () => {
      serve();
      const router = renderAt("/records/list?path=%2Fv1%2Fcases");
      fireEvent.click(await screen.findByText("case-b"));
      await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fcases&row=case-b"));
      const detail = await screen.findByRole("region", { name: "case-b" });
      expect(within(detail).getByText("kind")).toBeTruthy();
      expect(within(detail).getByText("filing")).toBeTruthy();
      expect(within(detail).getByText("opened at")).toBeTruthy();
      // Back closes the item, and a reload at the saved URL opens it again.
      const saved = href(router);
      cleanup();
      renderAt(saved);
      expect(await screen.findByRole("region", { name: "case-b" })).toBeTruthy();
    });

    it("opens the rest of the answer from its own row", async () => {
      serve();
      renderAt("/records/list?path=%2Fv1%2Fcases&row=everything%20else");
      const detail = await screen.findByRole("region", { name: "Everything else in this answer" });
      expect(within(detail).getByText("capacity")).toBeTruthy();
      expect(within(detail).getByText("10")).toBeTruthy();
    });

    it("shows an answer that is not a list as one record", async () => {
      serve();
      renderAt("/records/list?path=%2Fv1%2Fstatus");
      expect(await screen.findByRole("heading", { name: "/v1/status" })).toBeTruthy();
      expect(screen.getByText("v0.1.26")).toBeTruthy();
      expect(screen.getByText("storage")).toBeTruthy();
      expect(screen.queryByRole("table")).toBeNull();
    });

    it("types a path, adds a history entry and clears the old view", async () => {
      serve();
      const router = renderAt("/records/list?path=%2Fv1%2Fcases&q=news&sort=state&row=case-a");
      await screen.findByRole("region", { name: "case-a" });
      const input = screen.getByRole("textbox", { name: "Service path" }) as HTMLInputElement;
      expect(input.value).toBe("/v1/cases");
      fireEvent.change(input, { target: { value: "/v1/status" } });
      fireEvent.click(screen.getByRole("button", { name: "Open" }));
      await waitFor(() => expect(href(router)).toBe("/records/list?path=%2Fv1%2Fstatus"));
      expect(await screen.findByRole("heading", { name: "/v1/status" })).toBeTruthy();
      router.history.back();
      expect(await screen.findByRole("region", { name: "case-a" })).toBeTruthy(); // the row that was open is open again
      expect((screen.getByRole("textbox", { name: "Service path" }) as HTMLInputElement).value).toBe("/v1/cases");
      expect(href(router)).toBe("/records/list?path=%2Fv1%2Fcases&q=news&sort=state&row=case-a");
    });

    it("refuses a path outside /v1 before any request", async () => {
      serve();
      const router = renderAt("/records/list");
      const input = await screen.findByRole("textbox", { name: "Service path" });
      for (const bad of ["/api/home", "cases", "/v1/../api/home", "https://example.com/v1/x"]) {
        fireEvent.change(input, { target: { value: bad } });
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
        expect((await screen.findByRole("alert")).textContent).toBe("A service path starts with /v1/.");
        expect(href(router)).toBe("/records/list");
      }
      expect(fetch).not.toHaveBeenCalled();
    });

    it("refuses a path outside /v1 typed into the URL", async () => {
      serve();
      renderAt("/records/list?path=%2Fapi%2Fhome");
      expect(await screen.findByText("A service path starts with /v1/.")).toBeTruthy();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("says why a read failed and tries again", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ error: "no such route" }, 404)).mockResolvedValue(json(answers["/v1/status"])));
      renderAt("/records/list?path=%2Fv1%2Fnope");
      expect(await screen.findByText("The Mantik service said: no such route")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("v0.1.26")).toBeTruthy();
    });
  });
});
