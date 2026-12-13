package cli

import (
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/marketscan"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// TestWebMarketFixture writes a market scan and a list of closes, and the
// rows and head line scanPane and allStocksPane make of them, to
// web/src/sections/testdata/. The web app's Stocks › Market scan and All
// stocks expect the same. Rewrite them with UPDATE_WEB_FIXTURES=1.
func TestWebMarketFixture(t *testing.T) {
	ratio, thin := 3.456, 0.05
	average := 1_234_567.0
	scan := marketscan.Scan{
		Version: "market-scan-v2", SessionDate: "2026-12-11",
		// A year before the test's clock, so the head names the date, not a time.
		ObservedAt: time.Date(2025, 12, 12, 12, 0, 0, 0, time.UTC), ReferenceObservedAt: time.Date(2025, 12, 12, 11, 0, 0, 0, time.UTC),
		Counts: marketscan.Counts{Listed: 13243, Priced: 11850, Liquid: 6115, Ranked: 6001, ShareActions: 1, Distributions: 2, NewHighs: 1, NewLows: 1},
		Picks: []marketscan.Row{
			{AssetID: "a-1", Symbol: "ACHR", Open: "8.10", Close: "8.9100", PreviousClose: "7.5", MovePercent: 18.8, GapPercent: 8, Volume: 41_200_000, AverageVolume: &average, VolumeRatio: &ratio, YearHigh: "9.5", YearLow: "2.1", NewHigh: false,
				Reason: "Up 18.80% on 3.5× its usual volume"},
			{AssetID: "a-2", Symbol: "QQQ", Open: "500", Close: "498.25", PreviousClose: "498.30", MovePercent: -0.004, GapPercent: 0.2, Volume: 900, Reason: "Quiet\n  fund\tpick"},
		},
		Movers: []marketscan.Row{
			{AssetID: "a-3", Symbol: "BRK.B", Open: "0.9", Close: "0.5", PreviousClose: "0.9", MovePercent: -44.44, GapPercent: 0, Volume: 1500, VolumeRatio: &thin, Reason: "Down 44.44%",
				ShareActions: []string{"2026-11-02"}},
		},
		Volume: []marketscan.Row{
			{AssetID: "a-4", Symbol: "FUND", Open: "1000.5", Close: "1,234.5", PreviousClose: "999", MovePercent: 0.01, GapPercent: -0.02, Volume: 12_300, Reason: "Volume", YearHigh: "1300", YearLow: "900",
				Distributions: []marketscan.Distribution{{ExDate: "2026-03-01", Amount: "0.5", Symbol: "FUND"}, {ExDate: "2026-06-01", Amount: "0.51", Symbol: "FUND"}, {ExDate: "2026-09-01", Amount: "0.52", Symbol: "FUND"}, {ExDate: "2026-11-01", Amount: "0.53", Symbol: "FUND"}, {ExDate: "2026-12-11", Amount: "0.54", Symbol: "FUND"}}},
			{AssetID: "a-5", Symbol: "TWO", Open: "5", Close: "5", PreviousClose: "5", MovePercent: 0, Volume: 2_500_000_000, Reason: "Distributions",
				Distributions: []marketscan.Distribution{{ExDate: "2026-12-11", Amount: "0.1", Symbol: "TWO"}, {ExDate: "2026-12-04", Amount: "0.1", Symbol: "TWO"}}},
		},
		NewHighs: []marketscan.Row{{AssetID: "a-1", Symbol: "ACHR", Open: "8.10", Close: "8.91", PreviousClose: "7.5", MovePercent: 18.8, GapPercent: 8, Volume: 41_200_000, NewHigh: true, Reason: "New 52-week high"}},
	}
	closes := service.MarketCloses{Session: "2026-12-11", Stocks: []storage.LatestClose{
		{AssetID: "s-1", Symbol: "SPY", Date: "2026-12-11", Close: "605.10", Volume: 61_000_000, PreviousDate: "2026-12-10", PreviousClose: "600"},
		{AssetID: "s-2", Symbol: "OLD", Date: "2026-12-04", Close: "0.5", Volume: 900, PreviousDate: "2026-12-03", PreviousClose: "0.55"},
		{AssetID: "s-3", Symbol: "NEW", Date: "2026-12-11", Close: "12", Volume: 0},
		{AssetID: "s-4", Symbol: "FLAT", Date: "2026-12-11", Close: "12.345", Volume: 2_500, PreviousDate: "2026-12-10", PreviousClose: "12.345"},
		{AssetID: "s-5", Symbol: "BIG", Date: "2026-12-11", Close: "1234567.891", Volume: 7_654_321_000, PreviousDate: "2026-12-10", PreviousClose: "1234567.891"},
		{AssetID: "s-6", Symbol: "BAD", Date: "2026-12-11", Close: "n/a", Volume: 10, PreviousClose: "3"},
	}}
	oneClose := service.MarketCloses{Session: "2026-12-11", Stocks: closes.Stocks[:1]}

	// The head is one line here, not wrapped to a terminal's width.
	fixture := func(p tuiPane) systemFixturePane {
		head := p.head
		if head != nil {
			p.head = func(int) []string { return head(100_000) }
		}
		return systemFixture(p)
	}
	checkSystemFixtures(t, "TestWebMarketFixture", map[string]any{
		"market-scan.json":   scan,
		"market-closes.json": closes,
		"market.json": map[string]systemFixturePane{
			"scan":      fixture(scanPane(nil, scan, true)),
			"no-scan":   fixture(scanPane(nil, marketscan.Scan{}, false)),
			"closes":    fixture(allStocksPane(nil, closes)),
			"one-close": fixture(allStocksPane(nil, oneClose)),
			"no-closes": fixture(allStocksPane(nil, service.MarketCloses{})),
		},
	})
	if got := fixture(scanPane(nil, scan, true)).HeadLines; len(got) != 1 || !strings.Contains(got[0], "scanned 12 Dec 2025") {
		t.Errorf("scan head = %q, want one line that names the scan's date", got)
	}
}
