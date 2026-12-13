import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { builtSection, tabs } from "./layout/tabs";
import { makeRouter } from "./router";

function renderAt(url: string) {
  render(<App router={makeRouter(createMemoryHistory({ initialEntries: [url] }))} queryClient={new QueryClient()} />);
}

// Home reads the overview; these tests do not look at it.
function renderHome() {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  renderAt("/home/home");
}

describe("App", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {}); // jsdom has no scrolling; the router resets it on navigation
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("names the product", async () => {
    renderHome();
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Mantik");
  });

  it("posts the sign-out form to the server", async () => {
    renderHome();
    const button = await screen.findByRole("button", { name: "Sign out" });
    const form = button.closest("form");
    expect(form?.method).toBe("post");
    expect(form?.getAttribute("action")).toBe("/sign-out");
  });

  // The first section not built yet, so the test survives each section PR.
  const unbuilt = tabs.flatMap((tab) => tab.sections.map((section) => ({ tab, section }))).find(({ tab, section }) => !builtSection(tab.id, section.id));
  it.skipIf(!unbuilt)("starts no network request on a section it has not built", async () => {
    const { tab, section } = unbuilt!;
    const fetch = vi.fn(() => Promise.reject(new Error("unexpected fetch")));
    vi.stubGlobal("fetch", fetch);
    renderAt(`/${tab.id}/${section.id}`);
    await screen.findByText(`${tab.title} › ${section.title} is not in the web app yet.`);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("switches between the system theme, light and dark", async () => {
    renderHome();
    const toggle = await screen.findByRole("button", { name: /^Theme: as the system/ });
    toggle.click();
    expect(await screen.findByRole("button", { name: /^Theme: light/ })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("light");
    screen.getByRole("button", { name: /^Theme: light/ }).click();
    expect(await screen.findByRole("button", { name: /^Theme: dark/ })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("dark");
    screen.getByRole("button", { name: /^Theme: dark/ }).click();
    expect(await screen.findByRole("button", { name: /^Theme: as the system/ })).toBeTruthy();
  });
});
