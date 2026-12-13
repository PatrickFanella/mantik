import { describe, expect, it, vi } from "vitest";
import { askInvestigate } from "./investigate";
import type { ActionContext, Form } from "./types";

const ctx = (id: number | null = 7) => ({ form: vi.fn(), say: vi.fn(), startJob: vi.fn(async () => id ?? undefined) }) satisfies Pick<ActionContext, "form" | "say" | "startJob">;
const formOf = (c: ReturnType<typeof ctx>) => vi.mocked(c.form).mock.calls[0][0] as Form;

describe("the investigation form", () => {
  it("is the terminal app's: a stock, a question and who writes it up", () => {
    const c = ctx();
    askInvestigate(c, "AAPL", "why?");
    const form = formOf(c);
    expect(form.title).toBe("Investigate a stock");
    expect(form.intro).toContain("It is not trading advice and cannot place an order.");
    expect(form.fields.map((f) => [f.label, f.value, f.options])).toEqual([
      ["Stock", "AAPL", undefined],
      ["Question (optional)", "why?", undefined],
      ["Written up by", "claude", ["claude", "codex", "nobody"]],
    ]);
    expect(form.fields[2].hint).toContain("40 model calls a day");
  });

  it("starts the run with the answers and says where the note will be", async () => {
    const c = ctx();
    askInvestigate(c);
    await formOf(c).submit(["aapl", "what happened?", "codex"]);
    expect(c.startJob).toHaveBeenCalledWith({ kind: "investigate", symbol: "AAPL", question: "what happened?", writer: "codex" }, { reload: [["/api/investigations"], ["/api/home"]] });
    expect(c.say).toHaveBeenCalledWith("Investigating AAPL… The note will be in Research, Investigations.");
  });

  it("sends no question when there is none, and \"nobody\" as none", async () => {
    const c = ctx();
    askInvestigate(c);
    await formOf(c).submit(["$spy", "", "nobody"]);
    expect(c.startJob).toHaveBeenCalledWith({ kind: "investigate", symbol: "SPY", writer: "none" }, expect.anything());
  });

  it("keeps the form open for what the terminal app refuses", async () => {
    const c = ctx();
    askInvestigate(c);
    const form = formOf(c);
    await expect(form.submit(["", "", "claude"])).rejects.toThrow("Type one stock symbol, for example AAPL.");
    await expect(form.submit(["AAPL MSFT", "", "claude"])).rejects.toThrow("Type one stock symbol");
    await expect(form.submit(["AAPL", "x".repeat(501), "claude"])).rejects.toThrow("the question is too long");
    await expect(form.submit(["AAPL", "é".repeat(251), "claude"])).rejects.toThrow("the question is too long"); // 502 bytes
    await expect(form.submit(["AAPL", "é".repeat(250), "claude"])).resolves.toBeUndefined();
    expect(c.startJob).toHaveBeenCalledOnce();
  });

  it("says nothing of a note when the run did not start", async () => {
    const c = ctx(null); // the owner said no to a question the server asked
    askInvestigate(c);
    await formOf(c).submit(["AAPL", "", "claude"]);
    expect(c.say).not.toHaveBeenCalled();
  });
});
