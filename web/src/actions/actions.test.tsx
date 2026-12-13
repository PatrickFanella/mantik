// The key handler, the palette, the keys box, the confirmation dialog and the
// touch menus, with test actions on System › Health.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { makeRouter } from "@/router";
import operations from "@/sections/testdata/operations.json";
import { tabs } from "@/layout/tabs";
import { sectionActions, startActions } from "./registry";
import type { Action, ActionContext } from "./types";

const ran = vi.fn<(key: string, ctx: ActionContext) => void>();
const testActions: Action[] = [
  { key: "a", label: "add a part", needsRow: false, run: (ctx) => ran("a", ctx) },
  { key: "t", label: "test this part", needsRow: true, run: (ctx) => ran("t", ctx) },
  {
    key: "x",
    label: "stop this part",
    needsRow: true,
    confirm: ({ row }) => ({ title: "Stop this part?", warning: "It stays stopped until it is started again.", terms: `Part ${row?.key}, after change 3.` }),
    run: (ctx) => ran("x", ctx),
  },
];

function renderAt(url: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [url] }));
  render(<App router={router} queryClient={new QueryClient()} />);
  return router;
}

const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key, ...init });
const rowOf = (n: number) => ran.mock.calls[n][1].row?.key;
const notice = () => screen.getByRole("status").textContent;
const sectionCount = tabs.flatMap((t) => t.sections).length;
// The palette lists every section, every action of every section (the test
// actions and the real ones), every run to start, and Go to a stock.
const choices = () => sectionCount + Object.values(sectionActions).reduce((n, a) => n + a.length, 0) + startActions.length + 1;

describe("keys, the palette and actions", () => {
  const scrollIntoView = Element.prototype.scrollIntoView;
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {}; // cmdk keeps the chosen item in sight; jsdom does not scroll
  });
  afterAll(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  beforeEach(() => {
    sectionActions["system/health"] = testActions;
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(operations), { headers: { "Content-Type": "application/json" } })));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    delete sectionActions["system/health"];
    cleanup();
    ran.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("runs a section's action by its key", async () => {
    renderAt("/system/health");
    await screen.findByText("Market scan");
    press("a");
    expect(ran).toHaveBeenCalledTimes(1);
    expect(rowOf(0)).toBeUndefined();
  });

  it("runs a row's action on the opened row, and says when no row is open", async () => {
    renderAt("/system/health");
    await screen.findByText("Market scan");
    press("t");
    expect(ran).not.toHaveBeenCalled();
    expect(notice()).toBe("Open a row first.");

    cleanup();
    const router = renderAt("/system/health?row=market_scan");
    await screen.findByRole("heading", { name: "Market scan" });
    press("t");
    expect(rowOf(0)).toBe("market_scan");
    expect(router.state.location.href).toBe("/system/health?row=market_scan");
  });

  it("lets a section's key win over what the focused row does with it", async () => {
    sectionActions["system/health"] = [{ key: "enter", label: "start this part", needsRow: false, run: (ctx) => ran("enter", ctx) }];
    const router = renderAt("/system/health");
    const row = (await screen.findByText("Market scan")).closest("tr")!;
    row.focus();
    press("Enter", {}, row);
    expect(ran).toHaveBeenCalledTimes(1);
    expect(router.state.location.href).toBe("/system/health");
  });

  it("does nothing on a key typed in a text field, or with Alt, Meta or Ctrl held", async () => {
    renderAt("/system/health");
    const filter = await screen.findByLabelText("Filter rows");
    for (const key of ["a", "?", ":", "/"]) press(key, {}, filter);
    press("a", { altKey: true }, document.body);
    press("a", { metaKey: true }, document.body);
    press("a", { ctrlKey: true }, document.body);
    press(":", { metaKey: true }, document.body);
    expect(ran).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists the app's keys and this page's actions on ?", async () => {
    renderAt("/system/health");
    await screen.findByText("Market scan");
    press("?");
    const box = await screen.findByRole("dialog", { name: "Keys" });
    expect(within(box).getByText("filter the list")).toBeTruthy();
    const here = within(box).getByRole("region", { name: "On this page" });
    expect(Array.from(here.querySelectorAll("dt, dd")).map((e) => e.textContent)).toEqual(["a", "add a part", "t", "test this part", "x", "stop this part"]);
    press("x"); // keys go to the open box, not the page
    expect(ran).not.toHaveBeenCalled();
    press("Escape");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("focuses the filter on /; Enter keeps the filter and Esc clears it", async () => {
    const router = renderAt("/system/health");
    const filter = (await screen.findByLabelText("Filter rows")) as HTMLInputElement;
    press("/");
    expect(document.activeElement).toBe(filter);
    fireEvent.change(filter, { target: { value: "scan" } });
    await waitFor(() => expect(router.state.location.href).toBe("/system/health?q=scan"));
    press("Enter", {}, filter);
    expect(document.activeElement).not.toBe(filter);
    expect(router.state.location.href).toBe("/system/health?q=scan");
    press("/");
    press("Escape", {}, filter);
    await waitFor(() => expect(router.state.location.href).toBe("/system/health"));
    expect(document.activeElement).not.toBe(filter);
  });

  it("opens the palette on :, Ctrl+K, Ctrl+P and the Do anything button, with every tab, section and action", async () => {
    renderAt("/system/health");
    await screen.findByText("Market scan");
    for (const open of [() => press(":"), () => press("k", { ctrlKey: true }), () => press("p", { ctrlKey: true }), () => fireEvent.click(screen.getByRole("button", { name: "Do anything" }))]) {
      open();
      const box = await screen.findByRole("dialog", { name: "What do you want to do?" });
      expect(within(box).getAllByRole("option")).toHaveLength(choices());
      expect(within(box).getByText(`${choices()} choices · enter: go · esc: close`)).toBeTruthy();
      press("Escape");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("goes to the section picked in the palette", async () => {
    const router = renderAt("/system/health");
    await screen.findByText("Market scan");
    press(":");
    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "prob" } });
    const options = await screen.findAllByRole("option");
    expect(options[0].textContent).toBe("System › Problemsgo to");
    await waitFor(() => expect(options[0].getAttribute("aria-selected")).toBe("true"));
    press("Enter", {}, input);
    await waitFor(() => expect(router.state.location.href).toBe("/system/problems"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("runs this page's action picked in the palette on the opened row, and says when nothing matches", async () => {
    renderAt("/system/health?row=market_scan");
    await screen.findByRole("heading", { name: "Market scan" });
    press(":");
    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(await screen.findByText("Nothing matches.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "test" } });
    fireEvent.click(await screen.findByRole("option", { name: /^Test this part/ }));
    expect(rowOf(0)).toBe("market_scan");

    // One that asks first: the closing palette leaves the focus on No.
    press(":");
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "stop" } });
    fireEvent.click(await screen.findByRole("option", { name: /^Stop this part/ }));
    const no = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "No" });
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(no);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before an action that needs it, runs it only on yes, and cancels on Esc or n", async () => {
    renderAt("/system/health?row=market_scan");
    await screen.findByRole("heading", { name: "Market scan" });

    press("x");
    let box = await screen.findByRole("alertdialog", { name: "Stop this part?" });
    expect(within(box).getByText("It stays stopped until it is started again.")).toBeTruthy();
    expect(within(box).getByText("Part market_scan, after change 3.")).toBeTruthy();
    expect(document.activeElement).toBe(within(box).getByRole("button", { name: "No" }));
    press("Escape");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(ran).not.toHaveBeenCalled();
    expect(notice()).toBe("Cancelled. Nothing was changed.");

    press("x");
    await screen.findByRole("alertdialog");
    press("n");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(ran).not.toHaveBeenCalled();

    press("x");
    box = await screen.findByRole("alertdialog");
    fireEvent.click(within(box).getByRole("button", { name: "Yes" }));
    expect(rowOf(0)).toBe("market_scan");

    press("x");
    await screen.findByRole("alertdialog");
    press("y");
    expect(ran).toHaveBeenCalledTimes(2);
  });

  it("reaches every action by touch: the section's menu and each row's", async () => {
    const router = renderAt("/system/health");
    await screen.findByText("Market scan");

    fireEvent.keyDown(screen.getByRole("button", { name: "Actions on this page" }), { key: "Enter" });
    let menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Add a parta"]);
    fireEvent.click(within(menu).getByRole("menuitem"));
    expect(ran).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Market scan" }), { key: "Enter" });
    menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Add a parta", "Test this partt", "Stop this partx"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: /^Stop this part/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Yes" }));
    expect(rowOf(1)).toBe("market_scan");
    expect(router.state.location.href).toBe("/system/health"); // the menu does not open the row
  });

  it("shows an action's error at the foot of the page", async () => {
    sectionActions["system/health"] = [
      {
        key: "f",
        label: "fail",
        needsRow: false,
        run: async () => {
          throw new Error("The service refused it.");
        },
      },
    ];
    renderAt("/system/health");
    await screen.findByText("Market scan");
    await act(async () => {
      press("f");
    });
    await waitFor(() => expect(notice()).toBe("The service refused it."));
    expect(screen.getByRole("status").className).toContain("text-tone-bad");
  });

  it("opens no dialog and runs nothing when an action's confirm says why and returns nothing", async () => {
    sectionActions["system/health"] = [
      {
        key: "c",
        label: "change it",
        needsRow: true,
        confirm: ({ say }) => {
          say("It is changed somewhere else.");
          return undefined;
        },
        run: (ctx) => ran("c", ctx),
      },
    ];
    renderAt("/system/health?row=market_scan");
    await screen.findByRole("heading", { name: "Market scan" });
    press("c");
    await waitFor(() => expect(notice()).toBe("It is changed somewhere else."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(ran).not.toHaveBeenCalled();
  });
});
