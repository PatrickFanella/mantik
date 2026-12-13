package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/domain"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// Fixtures for the web app's System › Problems, Data and Activity. Each test
// writes a service answer and the rows and head lines the terminal app's pane
// makes of it to web/src/sections/testdata/, and the web tests expect the
// TypeScript pane to give the same. Rewrite them with UPDATE_WEB_FIXTURES=1.

type systemFixtureCell struct {
	Text string   `json:"text"`
	Tone string   `json:"tone"`
	Num  *float64 `json:"num,omitempty"`
}

type systemFixtureRow struct {
	Key   string              `json:"key"`
	Cells []systemFixtureCell `json:"cells"`
}

type systemFixturePane struct {
	HeadLines []string           `json:"headLines"`
	Rows      []systemFixtureRow `json:"rows"`
}

var ansiEscape = regexp.MustCompile(`\x1b\[[0-9;]*m`)

// systemFixture describes pane as the web tests compare it. timeColumns are
// the columns whose text the browser writes in its own time zone, so only
// their sort value is kept.
func systemFixture(p tuiPane, timeColumns ...int) systemFixturePane {
	toneName := map[tone]string{toneNone: "none", toneDim: "dim", toneGood: "good", toneBad: "bad", toneWarn: "warn"}
	out := systemFixturePane{HeadLines: []string{}, Rows: []systemFixtureRow{}}
	if p.head != nil {
		lines := p.head(200)
		for len(lines) > 0 && lines[len(lines)-1] == "" {
			lines = lines[:len(lines)-1]
		}
		for _, line := range lines {
			out.HeadLines = append(out.HeadLines, ansiEscape.ReplaceAllString(line, ""))
		}
	}
	for _, r := range p.rows {
		row := systemFixtureRow{Key: r.key}
		for i, c := range r.cells {
			if slicesContains(timeColumns, i) {
				c.text = ""
			}
			cell := systemFixtureCell{Text: c.text, Tone: toneName[c.tone]}
			if c.numeric {
				cell.Num = &c.num
			}
			row.Cells = append(row.Cells, cell)
		}
		out.Rows = append(out.Rows, row)
	}
	return out
}

func slicesContains(list []int, v int) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// checkSystemFixtures compares files with what the tests produced, or writes
// them when UPDATE_WEB_FIXTURES is set.
func checkSystemFixtures(t *testing.T, test string, files map[string]any) {
	t.Helper()
	for name, value := range files {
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
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run %s ./internal/cli", name, test)
		}
	}
}

// TestWebProblemsFixture writes a page from /v1/exceptions and the rows
// problemsPane makes of it: open problems first, then newest first, with ties
// at the nanosecond kept in the service's order.
func TestWebProblemsFixture(t *testing.T) {
	at := time.Date(2026, 12, 12, 20, 44, 0, 123456789, time.UTC)
	item := func(id, code, capability, status string, seen time.Time) domain.OperationalException {
		return domain.OperationalException{ID: id, CaseID: "case-" + id, DefinitionID: "protect-" + id, Code: code, Capability: capability, Status: status, At: seen}
	}
	resolved := item("exc-resolved-new", "quote_stale", "protective_monitoring", "resolved", at.Add(-time.Hour))
	resolved.ResolvedAt = at.Add(-30 * time.Minute)
	resolved.TerminalOutcome = "recovered"
	older := item("exc-open-old", "worker_stopped", "action_delivery", "open", at.Add(-48*time.Hour))
	older.Severity = "high"
	older.EvidenceRefs = []string{"worker:action_delivery"}
	page := domain.ExceptionPage{Mode: "paper", Scope: "service", HasMore: true, NextAfter: "exc-open-old", Items: []domain.OperationalException{
		resolved,
		older,
		item("exc-open-same-a", "daily_bars_stale", "daily_bars", "open", at.Add(-time.Minute)),
		item("exc-open-same-b", "connector_unavailable", "social_bluesky_intake", "open", at.Add(-time.Minute).Add(-77*time.Nanosecond)),
		item("exc-failed", "alpaca_unavailable", "", "failed", at.Add(-2*time.Hour)),
		item("exc-degraded", "market_scan_slow", "market_scan", "degraded", at.Add(-3*time.Hour)),
		item("exc-pending", "recovery_pending", "theory_check", "pending", at.Add(-4*time.Hour)),
	}}
	none := domain.ExceptionPage{Mode: "paper", Scope: "service"}

	checkSystemFixtures(t, "TestWebProblemsFixture", map[string]any{
		"exceptions.json": page,
		"problems.json":   map[string]systemFixturePane{"some": systemFixture(problemsPane(page), 0), "none": systemFixture(problemsPane(none), 0)},
	})
}

// TestWebDataFixture writes a /v1/trading-records answer and the head lines
// and rows dataPane makes of it.
func TestWebDataFixture(t *testing.T) {
	records := storage.TradingRecords{
		DailyBars: []storage.DailyBarListing{
			{Symbol: "SPY", Days: 1258, First: "2021-12-13", Last: "2026-12-11"},
			{Symbol: "ACHR", Days: 9, First: "2026-11-27", Last: "2026-12-11"},
			{Symbol: "BRK.B", Days: 1, First: "2026-12-11", Last: "2026-12-11"},
			{Symbol: "QQQ", Days: 0, First: "—", Last: "—"},
		},
		DailyBarStocks: 4, DailyBarLast: "2026-12-11",
		CashRates: []storage.CashRateListing{
			{Series: "DTB3", Days: 1258, Last: "2026-12-10", Percent: "3.6000"},
			{Series: "SOFR", Days: 1, Last: "2026-12-11", Percent: "3.65"},
			{Series: "FEDFUNDS", Days: 2, Last: "2026-12-01", Percent: "4"},
			{Series: "T10Y", Days: 1250, Last: "2026-12-11", Percent: "4.2500"}, // 1.25K: Go rounds the tie to even
		},
	}
	noRates := storage.TradingRecords{DailyBars: records.DailyBars[:1]}
	none := storage.TradingRecords{}

	checkSystemFixtures(t, "TestWebDataFixture", map[string]any{
		"trading-records.json": records,
		"data.json":            map[string]systemFixturePane{"rates": systemFixture(dataPane(records)), "no-rates": systemFixture(dataPane(noRates)), "none": systemFixture(dataPane(none))},
	})
}

// activityFixturePage is a /v1/activity answer, written by hand because Event
// has no case_id and the terminal app reads one if a record has it.
const activityFixturePage = `{
  "mode": "paper",
  "through": 90,
  "next_after": 90,
  "has_more": false,
  "items": [
    {"sequence": 81, "event": {"id": "ev-81", "kind": "exception.recorded", "observation_id": "obs-81", "at": "2026-12-12T20:40:00Z", "exception": {"id": "exc-1", "code": "quote_stale", "status": "open"}, "exception_id": "exc-1"}},
    {"sequence": 83, "event": {"id": "ev-83", "kind": "observation.received", "observation_id": "0123456789abcdef0123456789abcdef0123456789abcdef", "at": "2026-12-12T20:41:00.5Z"}},
    {"sequence": 84, "event": {"id": "ev-84", "kind": "routing_state.changed", "case_id": "case-7", "observation_id": "obs-84", "at": "2026-12-12T20:41:30Z"}},
    {"sequence": 85, "event": {"id": "ev-85", "kind": "exception.resolved", "observation_id": "", "at": "2026-12-12T20:42:00Z", "exception_id": "exc_closed_1"}},
    {"sequence": 87, "event": {"id": "ev-87", "kind": "timer.fired", "observation_id": "", "at": "2026-12-12T20:43:00Z"}},
    {"sequence": 88, "event": {"id": "ev-88", "kind": "decision.made", "observation_id": "obs_88_spy", "at": "0001-01-01T00:00:00Z"}},
    {"sequence": 90, "event": {"id": "ev-90", "kind": "action.sent", "observation_id": "obs-90", "at": "2026-12-12T20:44:00.123456789Z"}}
  ]
}
`

// TestWebActivityFixture writes a /v1/activity answer and the rows
// activityPane makes of it, newest first.
func TestWebActivityFixture(t *testing.T) {
	var indented bytes.Buffer
	if err := json.Indent(&indented, []byte(activityFixturePage), "", "  "); err != nil {
		t.Fatal(err)
	}
	v, err := decodeOrdered([]byte(activityFixturePage))
	if err != nil {
		t.Fatal(err)
	}
	items, _ := jsonPath(v, "items").([]any)
	if len(items) != 7 {
		t.Fatalf("the fixture has %d items, want 7", len(items))
	}
	check := systemFixture(activityPane(items), 0)
	if got := check.Rows[0].Key; got != "90" {
		t.Fatalf("the newest row is %s, want 90", got)
	}
	if !strings.Contains(check.Rows[3].Cells[3].Text, "exc closed 1") {
		t.Fatalf("the about column of row 85 is %q", check.Rows[3].Cells[3].Text)
	}
	checkSystemFixtures(t, "TestWebActivityFixture", map[string]any{
		"activity.json":      json.RawMessage(bytes.TrimSpace(indented.Bytes())),
		"activity-rows.json": map[string]systemFixturePane{"some": check, "none": systemFixture(activityPane(nil), 0)},
	})
}
