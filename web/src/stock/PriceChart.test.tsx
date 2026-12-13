import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom has no canvas, so Lightweight Charts is replaced by a recorder.
const made = vi.hoisted(() => {
  const series: { options: Record<string, unknown>; data: unknown[]; applyOptions: ReturnType<typeof vi.fn>; setData: ReturnType<typeof vi.fn> }[] = [];
  const chart = {
    options: {} as Record<string, unknown>,
    applyOptions: vi.fn(),
    remove: vi.fn(),
    fitContent: vi.fn(),
  };
  return { series, chart };
});
vi.mock("lightweight-charts", () => ({
  ColorType: { Solid: "solid" },
  LineSeries: "line",
  createChart: vi.fn((_el: HTMLElement, options: Record<string, unknown>) => {
    made.chart.options = options;
    return {
      addSeries: (_kind: string, options: Record<string, unknown>) => {
        const s = { options, data: [] as unknown[], applyOptions: vi.fn(), setData: vi.fn((d: unknown[]) => (s.data = d)) };
        made.series.push(s);
        return s;
      },
      applyOptions: made.chart.applyOptions,
      remove: made.chart.remove,
      timeScale: () => ({ fitContent: made.chart.fitContent }),
    };
  }),
}));

import { createChart } from "lightweight-charts";
import { PriceChart } from "./PriceChart";
import type { StockChart } from "./view";

const data: StockChart = {
  own: [{ time: "2026-12-10", value: 10 }, { time: "2026-12-11", value: 11 }],
  market: [{ time: "2026-12-10", value: 10 }, { time: "2026-12-11", value: 10.5 }],
  tone: "good",
  caption: "One year of closes; grey is SPY from the same start",
};

describe("PriceChart", () => {
  beforeEach(() => {
    made.series.length = 0;
    vi.mocked(createChart).mockClear();
    for (const [k, v] of Object.entries({ "--tone-good": "#047857", "--tone-bad": "#b91c1c", "--tone-dim": "#64748b", "--border": "#e2e8f0" })) document.documentElement.style.setProperty(k, v);
  });
  afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute("style");
    vi.clearAllMocks();
  });

  it("draws the closes and SPY in the theme's colours, and names the chart", () => {
    render(<PriceChart symbol="NVDA" chart={data} />);
    expect(createChart).toHaveBeenCalledOnce();
    expect(screen.getByRole("img", { name: "NVDA: One year of closes; grey is SPY from the same start" })).toBeTruthy();
    expect(screen.getByText(data.caption)).toBeTruthy();
    const [market, own] = made.series;
    expect(own.options.color).toBe("#047857");
    expect(market.options.color).toBe("#64748b");
    expect(own.data).toEqual(data.own);
    expect(market.data).toEqual(data.market);
    expect(made.chart.fitContent).toHaveBeenCalled();
  });

  it("follows a change of theme without making a new chart", async () => {
    render(<PriceChart symbol="NVDA" chart={data} />);
    document.documentElement.style.setProperty("--tone-good", "#34d399");
    document.documentElement.style.setProperty("--tone-dim", "#94a3b8");
    document.documentElement.dataset.theme = "dark";
    await vi.waitFor(() => expect(made.chart.applyOptions).toHaveBeenCalled());
    expect(made.series[1].applyOptions).toHaveBeenCalledWith({ color: "#34d399" });
    expect(made.series[0].applyOptions).toHaveBeenCalledWith({ color: "#94a3b8" });
    expect(made.chart.applyOptions).toHaveBeenCalledWith(expect.objectContaining({ layout: { textColor: "#94a3b8" } }));
    expect(createChart).toHaveBeenCalledOnce();
    delete document.documentElement.dataset.theme;
  });

  it("replaces its data and line colour on a new answer, and removes the chart on leaving", () => {
    const { rerender, unmount } = render(<PriceChart symbol="NVDA" chart={data} />);
    rerender(<PriceChart symbol="NVDA" chart={{ ...data, own: [{ time: "2026-12-12", value: 9 }], tone: "bad" }} />);
    expect(made.series[1].data).toEqual([{ time: "2026-12-12", value: 9 }]);
    expect(made.series[1].applyOptions).toHaveBeenLastCalledWith({ color: "#b91c1c" });
    expect(createChart).toHaveBeenCalledOnce();
    unmount();
    expect(made.chart.remove).toHaveBeenCalledOnce();
  });
});
