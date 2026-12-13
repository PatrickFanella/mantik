package cli

import (
	"bytes"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/alpaca"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
)

// stockFixtureDays is a year and more of daily bars on the weekdays from
// 2025-09-01, with a price that wanders but is the same on every run.
func stockFixtureDays(count int, start float64, wave float64) []alpaca.StockDay {
	days := []alpaca.StockDay{}
	day := time.Date(2025, 9, 1, 0, 0, 0, 0, time.UTC)
	for i := 0; len(days) < count; day = day.AddDate(0, 0, 1) {
		if day.Weekday() == time.Saturday || day.Weekday() == time.Sunday {
			continue
		}
		x := float64(i)
		cents := func(v float64) float64 { return math.Round(v*100) / 100 }
		closePrice := start + wave*math.Sin(x/9) + x*0.05 + 0.4*wave*math.Sin(x*1.7)
		days = append(days, alpaca.StockDay{
			Date: day.Format(time.DateOnly), Open: cents(closePrice - 0.2*wave*math.Cos(x)),
			High: cents(closePrice + 0.3*wave + 0.1*wave*math.Abs(math.Sin(x*0.3))), Low: cents(closePrice - 0.3*wave - 0.1*wave*math.Abs(math.Cos(x*0.4))),
			Close: cents(closePrice), Volume: int64(1_000_000 + 40_000*(i%17)),
		})
		i++
	}
	return days
}

// TestWebStockFixture writes service answers for GET /v1/market/stocks/{symbol}
// and what stockFacts makes of each. The web app's tests read both files and
// expect its own stock page to give the same numbers. Run with
// UPDATE_WEB_FIXTURES=1 to rewrite them.
func TestWebStockFixture(t *testing.T) {
	at := time.Date(2026, 12, 11, 20, 59, 0, 0, time.UTC)
	spy := stockFixtureDays(270, 600, 12)
	desc := alpaca.StockDescription{Symbol: "NVDA", Name: "NVIDIA Corporation Common Stock", Class: "us_equity", Exchange: "NASDAQ", Status: "active", Tradable: true, Shortable: true, Fractionable: true}
	news := []alpaca.StockNews{
		{ID: 1, At: at.Add(-3 * time.Hour), Headline: "Chipmaker beats\nestimates", Source: "benzinga", URL: "https://example.com/1", Symbols: []string{"NVDA"}},
		{ID: 2, At: at.Add(-30 * time.Hour), Headline: "Analyst raises target", Source: "reuters", Symbols: []string{"NVDA"}},
	}
	events := []alpaca.StockEvent{{ID: "a", Kind: "cash_dividend", Date: "2026-12-04", Detail: "$0.04 a share"}, {ID: "b", Kind: "forward_split", Date: "2026-06-10"}}
	days := stockFixtureDays(270, 120, 6)
	last := days[len(days)-1]
	regular := alpaca.StockQuote{Symbol: "NVDA", Price: math.Round((last.Close+1.37)*100) / 100, At: at, Bid: last.Close + 1.3, Ask: last.Close + 1.4, Open: last.Open, High: last.High + 2, Low: last.Low - 1, Volume: 1_234_567, PreviousClose: last.Close}
	delayed := regular
	delayed.Delayed, delayed.High, delayed.Low = true, 0, 0
	stocks := map[string]service.MarketStock{
		"full":       {Symbol: "NVDA", Asset: desc, Quote: &regular, Days: days, Benchmark: spy, News: news, Events: events, ReadAt: at},
		"delayed":    {Symbol: "NVDA", Asset: desc, Quote: &delayed, Days: days, Benchmark: spy, News: news, Events: events, ReadAt: at},
		"short":      {Symbol: "NVDA", Asset: desc, Days: days[len(days)-12:], Benchmark: []alpaca.StockDay{}, News: []alpaca.StockNews{}, Events: []alpaca.StockEvent{}, ReadAt: at},
		"spy":        {Symbol: "SPY", Asset: alpaca.StockDescription{Symbol: "SPY", Name: "SPDR S&P 500 ETF Trust", Exchange: "ARCA", Tradable: true}, Days: spy, Benchmark: spy, News: []alpaca.StockNews{}, Events: []alpaca.StockEvent{}, ReadAt: at},
		"parts":      {Symbol: "NVDA", Asset: desc, Quote: &regular, Days: []alpaca.StockDay{}, Benchmark: []alpaca.StockDay{}, News: []alpaca.StockNews{}, Events: events, Unavailable: map[string]string{"days": "alpaca timed out", "news": "the news feed refused\nthe request"}, ReadAt: at},
		"untradable": {Symbol: "NVDA", Asset: alpaca.StockDescription{Symbol: "NVDA", Name: "Halted", Exchange: "OTC"}, Days: days, Benchmark: spy, News: []alpaca.StockNews{}, Events: []alpaca.StockEvent{}, ReadAt: at},
	}
	facts := map[string][][2]string{}
	for name, stock := range stocks {
		list := stockFacts(measureStock(stock), stock.Quote)
		for i := range list {
			if list[i][0] == "Price from" { // the time is written by each side in its own zone
				list[i][1] = strings.TrimPrefix(list[i][1], shortTime(stock.Quote.At))
			}
		}
		facts[name] = list
	}

	for name, value := range map[string]any{"stocks.json": stocks, "facts.json": facts} {
		var want []byte
		var err error
		if name == "stocks.json" { // a year of bars a stock: one line each keeps the file readable
			want, err = json.Marshal(value)
		} else {
			want, err = json.MarshalIndent(value, "", "  ")
		}
		if err != nil {
			t.Fatal(err)
		}
		want = append(want, '\n')
		path := filepath.Join("..", "..", "web", "src", "stock", "testdata", name)
		if os.Getenv("UPDATE_WEB_FIXTURES") != "" {
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, want, 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		got, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, want) {
			t.Errorf("web/src/stock/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebStockFixture ./internal/cli", name)
		}
	}
}
