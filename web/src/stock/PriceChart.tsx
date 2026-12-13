// The year of daily closes, drawn with Lightweight Charts. The chart is made
// once and its data and colours are replaced when the answer or the theme
// changes, so a read every minute does not redraw it from scratch.
import { useEffect, useRef } from "react";
import { ColorType, createChart, LineSeries, type IChartApi, type ISeriesApi } from "lightweight-charts";
import type { StockChart } from "./view";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function colours(tone: StockChart["tone"]) {
  return {
    text: css("--tone-dim"),
    grid: css("--border"),
    line: css(tone === "good" ? "--tone-good" : tone === "bad" ? "--tone-bad" : "--tone-dim"),
    market: css("--tone-dim"),
  };
}

export function PriceChart({ symbol, chart: data }: { symbol: string; chart: StockChart }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(null);
  const own = useRef<ISeriesApi<"Line">>(null);
  const market = useRef<ISeriesApi<"Line">>(null);
  const latest = useRef(data); // what the theme observer restyles for

  useEffect(() => {
    const c = colours(latest.current.tone);
    const api = createChart(host.current!, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "rgba(0, 0, 0, 0)" }, textColor: c.text },
      grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
      rightPriceScale: { borderColor: c.grid },
      timeScale: { borderColor: c.grid },
    });
    chart.current = api;
    market.current = api.addSeries(LineSeries, { color: c.market, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    own.current = api.addSeries(LineSeries, { color: c.line, lineWidth: 2, priceLineVisible: false });
    // The theme is a data-theme attribute on <html> (lib/theme.ts).
    const restyle = () => {
      const c = colours(latest.current.tone);
      api.applyOptions({ layout: { textColor: c.text }, grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } }, rightPriceScale: { borderColor: c.grid }, timeScale: { borderColor: c.grid } });
      market.current?.applyOptions({ color: c.market });
      own.current?.applyOptions({ color: c.line });
    };
    const watch = new MutationObserver(restyle);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      watch.disconnect();
      api.remove();
      chart.current = own.current = market.current = null;
    };
  }, []);

  useEffect(() => {
    latest.current = data;
    const c = colours(data.tone);
    own.current?.applyOptions({ color: c.line });
    own.current?.setData(data.own);
    market.current?.setData(data.market);
    chart.current?.timeScale().fitContent();
  }, [data]);

  return (
    <figure className="my-3">
      <div ref={host} role="img" aria-label={`${symbol}: ${data.caption}`} className="h-72 w-full" />
      <figcaption className="mt-1 text-xs text-tone-dim">{data.caption}</figcaption>
    </figure>
  );
}
