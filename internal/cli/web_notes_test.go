package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/theory"
	"git.subcult.tv/subculture-collective/mantik/internal/web"
)

// TestWebNotesFixture writes what the web server answers for a few saved
// investigations and briefs, and what the terminal app shows of the same: the
// table's cells, a note's lines laid out without wrapping, and a brief's facts.
// The web app's tests read both files and expect Research › Investigations and
// Research › Daily briefs to give the same text. Run with UPDATE_WEB_FIXTURES=1
// to rewrite them.
func TestWebNotesFixture(t *testing.T) {
	at := time.Date(2026, 12, 12, 15, 44, 0, 0, time.UTC)
	spec := json.RawMessage(`{"kind":"expression"}`)
	kept := theory.Theory{Number: 1, Spec: spec, Symbols: []string{"NVDA"}, Reason: "Buys after a  weak week.", Evidence: []string{"P1", "N2"}, Status: theory.Kept, Name: "Weak week", Kind: "expression", Cadence: "daily"}
	recipe := theory.Theory{Number: 2, Spec: spec, Symbols: []string{"NVDA", "AMD"}, Reason: "Follows momentum.", Evidence: []string{"P1"}, Status: theory.Kept, Name: "Momentum", Kind: "momentum", Cadence: "weekly"}
	dropped := theory.Theory{Number: 3, Spec: spec, Symbols: []string{"NVDA"}, Reason: "Reads tomorrow's price.", Evidence: []string{}, Status: theory.Dropped, Dropped: "its rule looks ahead"}
	proposal := theory.Proposal{Spec: spec, Symbols: []string{"NVDA"}, Reason: "r", Evidence: []string{"P1"}}
	finding := func(text string, evidence ...string) hostinfo.Finding {
		return hostinfo.Finding{Text: text, Evidence: evidence}
	}

	notes := []hostinfo.NamedInvestigation{
		{Name: "20261212T154400Z-NVDA.json", Investigation: hostinfo.Investigation{
			Schema: hostinfo.InvestigationSchema, Symbol: "NVDA", Name: "NVIDIA Corp", Question: "Is the  dip   a buying chance?", At: at,
			Evidence: []hostinfo.Evidence{
				{ID: "P1", Kind: "price", Source: "alpaca", Text: "Closed at 140.10, down 4% on the week."},
				{ID: "N2", Kind: "news", At: "2026-12-11", Source: "Reuters", Text: "Chip   demand\nstays strong."},
				{ID: "E3", Kind: "event", At: "2026-12-10", Source: "alpaca", Text: "Dividend of 0.01."},
				{ID: "X4", Kind: "post", At: "2026-12-12T09:00:00Z", Source: "bluesky:someone", Text: "Buying more."},
				{ID: "N5", Kind: "news", Source: "AP", Text: "No date."},
			},
			Missing: map[string]string{"post": "the feed\nis down", "events": "timed out"},
			WriteUp: &hostinfo.WriteUp{
				Provider: "claude", Model: "claude-sonnet-5-5", Summary: "A weak week after a strong year.",
				Findings:  []hostinfo.Finding{finding("Fell 4% on the week.", "P1"), finding("No evidence listed")},
				Risks:     []hostinfo.Finding{finding("News may already be priced in.", "N2", "N5")},
				Questions: []string{"What did earnings say?"}, Dropped: 2,
				Theories: []theory.Proposal{proposal, proposal, proposal},
			},
			Theories:      &theory.Summary{Theories: []theory.Theory{kept, recipe, dropped}},
			TriedTheories: []string{"Buy the dip: failed its history check."},
		}},
		{Name: "20261212T140000Z-AMD.json", Investigation: hostinfo.Investigation{
			Schema: hostinfo.InvestigationSchema, Symbol: "AMD", At: at.Add(-90 * time.Minute), Evidence: []hostinfo.Evidence{{ID: "P1", Kind: "price", Source: "alpaca", Text: "Closed at 120."}},
			WriteUpFailure: "the writer is not signed in",
		}},
		{Name: "20261211T200000Z-BRK.B.json", Investigation: hostinfo.Investigation{
			Schema: hostinfo.InvestigationSchema, Symbol: "BRK.B", Name: "Berkshire Hathaway", At: at.Add(-20 * time.Hour),
			WriteUp:         &hostinfo.WriteUp{Provider: "codex", Summary: "Quiet.", Theories: []theory.Proposal{proposal}, UnreadTheories: 1},
			TheoriesFailure: "the service refused them",
		}},
		{Name: "20261210T200000Z-SPY.json", Investigation: hostinfo.Investigation{
			Schema: hostinfo.InvestigationSchema, Symbol: "SPY", At: at.Add(-44 * time.Hour),
			WriteUp: &hostinfo.WriteUp{Provider: "claude", Summary: "Flat.", Theories: []theory.Proposal{proposal, proposal}},
		}},
		{Name: "20261209T200000Z-QQQ.json", Investigation: hostinfo.Investigation{Schema: hostinfo.InvestigationSchema, Symbol: "QQQ", At: at.Add(-68 * time.Hour)}},
	}

	value := func(v string) service.BriefValue { return service.BriefValue{Value: v} }
	brief := func(date, book string, equity, twr string) hostinfo.NamedBrief {
		b := service.DailyBrief{BookID: book, AsOf: at, Equity: value(equity), BookTWR: value(twr), Cash: value("1234567.5"), Deposits: value("0"), Strategies: []service.BriefStrategy{{SleeveID: "s1"}, {SleeveID: "s2"}}}
		if equity == "" {
			b.Equity = service.BriefValue{Unavailable: "no valuation"}
			b.Cash, b.Deposits = service.BriefValue{}, service.BriefValue{Unavailable: "none yet"}
			b.Strategies = nil
		}
		return hostinfo.NamedBrief{Name: "brief-" + date + ".json", BriefReceipt: hostinfo.BriefReceipt{Request: hostinfo.BriefRequest{Date: date, BookID: book}, Brief: b}}
	}
	briefs := []hostinfo.NamedBrief{
		brief("2026-12-12", "evidence25-book-2", "100234.567", "0.0123456"),
		brief("2026-12-11", "evidence25-book-2", "999999.995", "-0.0001"),
		brief("2026-12-10", "evidence25-book-2", "-0.001", "0.00125"),
		brief("2026-12-09", "trial-book", "1000000", "0.0000004"),
		brief("2026-12-08", "trial-book", "5", "0.00375"),
		brief("2026-12-07", "trial-book", "0.5", "-0.00625"),
		brief("2026-12-06", "trial-book", "", ""),
	}

	toneName := map[tone]string{toneNone: "none", toneDim: "dim", toneGood: "good", toneBad: "bad", toneWarn: "warn"}
	type cell struct {
		Text string   `json:"text"`
		Tone string   `json:"tone"`
		Num  *float64 `json:"num,omitempty"`
	}
	cells := func(pane tuiPane) [][]cell {
		out := [][]cell{}
		for _, r := range pane.rows {
			var row []cell
			for i, c := range r.cells {
				if pane.columns[i].title == "When" { // times are written by the browser in its own zone
					c.text = ""
				}
				got := cell{Text: c.text, Tone: toneName[c.tone]}
				if c.numeric {
					got.Num = &c.num
				}
				row = append(row, got)
			}
			out = append(out, row)
		}
		return out
	}

	expectedNotes := map[string][]string{}
	var inv []hostinfo.Investigation
	noteJSON := map[string]hostinfo.Investigation{}
	for _, n := range notes {
		inv = append(inv, n.Investigation)
		noteJSON[n.Name] = n.Investigation
		lines := []string{}
		for i, line := range stockNoteLines(n.Investigation, 100000) {
			if line == "" {
				continue
			}
			if i == 1 { // the date is written by the browser in its own zone
				line = line[strings.Index(line, " · "):]
			}
			lines = append(lines, line)
		}
		expectedNotes[n.Name] = lines
	}

	var receipts []hostinfo.BriefReceipt
	briefJSON := map[string]web.Brief{}
	facts := map[string][][2]string{}
	for _, b := range briefs {
		receipts = append(receipts, b.BriefReceipt)
		briefJSON[b.Name] = web.Brief{Date: b.Request.Date, Brief: b.Brief}
		f := briefFacts(b.Brief)
		f[len(f)-1][1] = "" // Written is a time
		facts[b.Name] = f
	}

	files := map[string]any{
		"notes.json":    map[string]any{"list": web.InvestigationRows(notes), "notes": noteJSON},
		"briefs.json":   map[string]any{"list": web.BriefRows(briefs), "briefs": briefJSON},
		"research.json": map[string]any{"investigations": map[string]any{"cells": cells(notesPane(inv)), "lines": expectedNotes}, "briefs": map[string]any{"cells": cells(briefsPane(receipts)), "facts": facts}},
	}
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
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebNotesFixture ./internal/cli", name)
		}
	}
}
