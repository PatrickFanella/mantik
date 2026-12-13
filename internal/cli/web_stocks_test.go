package cli

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/alpaca"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
)

// webStocksInput is what the web app's Stocks section reads: the held stocks,
// the watchlist, the daily-price universe, the stocks looked up in the browser
// session, and the quotes and closes the service sent.
type webStocksInput struct {
	Held     []alpaca.PaperHolding `json:"held"`
	Watched  []string              `json:"watched"`
	Universe []string              `json:"universe"`
	Lookups  []string              `json:"lookups"`
	Quotes   []alpaca.StockQuote   `json:"quotes"`
	Closes   map[string][]float64  `json:"closes"`
}

// TestWebStocksFixture writes the inputs of the Stocks section and what
// stockOrder and stocksPane make of them. The web app's tests read both files
// and expect its Stocks › Stocks to list the same stocks in the same order with
// the same cells and tones. Run with UPDATE_WEB_FIXTURES=1 to rewrite them.
func TestWebStocksFixture(t *testing.T) {
	series := func(n int, start, step, wave float64) []float64 {
		out := make([]float64, n)
		for i := range out {
			out[i] = math.Round((start+step*float64(i)+wave*math.Sin(float64(i)/7))*100) / 100
		}
		return out
	}
	input := webStocksInput{
		Held:     []alpaca.PaperHolding{{Symbol: "NVDA", Qty: "12", CurrentPrice: "140.5", MarketValue: "1686", UnrealizedPL: "86"}, {Symbol: "AAPL", Qty: "3", CurrentPrice: "250", MarketValue: "1234567.8", UnrealizedPL: "-5"}, {Symbol: "bad", Qty: "1", CurrentPrice: "1", MarketValue: "1", UnrealizedPL: "0"}},
		Watched:  []string{"TSLA", "AAPL", "not a symbol"},
		Universe: []string{"SPY", "MSFT", "AMZN", "BRK.B", "msft", "PENNY", "FLAT"},
		Lookups:  []string{"GME", "MSFT", "$X", "GME"},
		Quotes: []alpaca.StockQuote{
			{Symbol: "NVDA", Price: 142.25, PreviousClose: 140, At: time.Date(2026, 12, 11, 20, 0, 0, 0, time.UTC)},
			{Symbol: "SPY", Price: 600.1, PreviousClose: 601.7},
			{Symbol: "GME", Price: 25.5},
			{Symbol: "PENNY", Price: 0.4321, PreviousClose: 0.4321},
		},
		Closes: map[string][]float64{
			"NVDA":  series(300, 80, 0.3, 4),
			"AAPL":  series(300, 300, -0.2, 6),
			"MSFT":  series(120, 400, 0.05, 3),
			"SPY":   series(300, 500, 0.35, 5),
			"QQQ":   series(300, 450, 0.4, 8),
			"BRK.B": series(15, 450, 0.5, 1),
			"AMZN":  {200},
			"GME":   {25, 25.5, 26},
			"PENNY": series(260, 0.3, 0.0005, 0.01),
			"FLAT":  series(70, 10, 0, 0),
		},
	}
	held := map[string]alpaca.PaperHolding{}
	for _, p := range input.Held {
		held[p.Symbol] = p
	}
	quotes := map[string]alpaca.StockQuote{}
	for _, q := range input.Quotes {
		quotes[q.Symbol] = q
	}
	order := stockOrder(held, input.Watched, input.Universe, input.Lookups)
	pane := stocksPane(nil, stockUniverse{held: held, watched: input.Watched, symbols: order}, quotes, input.Closes, nil)

	toneName := map[tone]string{toneNone: "none", toneDim: "dim", toneGood: "good", toneBad: "bad", toneWarn: "warn"}
	type cell struct {
		Text string   `json:"text"`
		Tone string   `json:"tone"`
		Num  *float64 `json:"num,omitempty"`
	}
	type row struct {
		Key   string `json:"key"`
		Cells []cell `json:"cells"`
	}
	rows := []row{}
	for _, r := range pane.rows {
		got := row{Key: r.key}
		for _, c := range r.cells {
			out := cell{Text: c.text, Tone: toneName[c.tone]}
			if c.numeric {
				out.Num = &c.num
			}
			got.Cells = append(got.Cells, out)
		}
		rows = append(rows, got)
	}
	var columns []string
	for _, c := range pane.columns {
		columns = append(columns, c.title)
	}
	output := map[string]any{
		"symbols": order,
		"columns": columns,
		"rows":    rows,
		"empty":   pane.empty,
		// The words above the table when prices are missing.
		"problems": map[string]string{
			"other":          marketProblem(&serviceError{"The Mantik service cannot be reached.", errors.New("refused")}),
			"not_configured": marketProblem(&serviceError{"The Mantik service said: no market view is configured", &httpFailure{Status: 404, Code: service.MarketNotConfigured}}),
		},
	}

	for name, value := range map[string]any{"stocks-input.json": input, "stocks-rows.json": output} {
		want, err := json.MarshalIndent(value, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		want = append(want, '\n')
		path := filepath.Join("..", "..", "web", "src", "sections", "testdata", name)
		if os.Getenv("UPDATE_WEB_FIXTURES") != "" {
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
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebStocksFixture ./internal/cli", name)
		}
	}
}
