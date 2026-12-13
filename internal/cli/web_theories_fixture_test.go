package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/theory"
	"git.subcult.tv/subculture-collective/mantik/internal/theoryrecord"
)

// TestWebTheoriesFixture writes the answers Research › Theories and Theory
// outcomes read (/v1/theories, /v1/theory-checks, /v1/theory-records and
// /v1/theory-outcomes) and what theoriesPane and theoryOutcomesPane make of
// them: the rows, the head text and, for each theory, the text of its
// detail. The web app's tests read both files and expect the same rows,
// stages, tones and words. Run with UPDATE_WEB_FIXTURES=1 to rewrite them.
func TestWebTheoriesFixture(t *testing.T) {
	at := time.Date(2026, 12, 12, 4, 14, 45, 0, time.UTC)
	score := func(v float64) *float64 { return &v }
	spec := json.RawMessage(`{"name":"lee_fall","score":{"op":"sub","args":[{"op":"const","value":0},{"op":"return","window":5}]},"gross":0.5,"long_only":true,"cadence":"weekly"}`)
	proposer := theory.Proposer{Provider: "claude", Model: "claude-sonnet-5-5", PromptSHA256: "ab12"}
	kept := func(n int, name, cadence string, symbols ...string) theory.Theory {
		return theory.Theory{Number: n, Spec: spec, Symbols: symbols, Reason: "Falls after insider buying have reversed " + name + ".", Evidence: []string{"P1", "N2"}, Status: theory.Kept,
			StrategyID: "strat-" + name, Name: name, Kind: "expression", Cadence: cadence, Warmup: 5}
	}
	ref := theory.Ref{SetID: "20261210T150000Z-LEE", Number: 1}
	sets := []theory.Summary{
		{ID: "20261212T041445Z-LEE", Symbol: "LEE", NoteAt: at, Proposer: proposer, RecordedAt: at, Theories: []theory.Theory{
			kept(1, "waiting_rule", "weekly", "LEE"),
			kept(2, "lead_rule", "daily", "LEE", "JOF"),
			kept(3, "lead_no_score", "monthly", "LEO"),
			{Number: 4, Spec: spec, Symbols: []string{"LEE"}, Reason: "A guess.", Evidence: []string{"P1"}, Status: theory.Dropped, Dropped: "it gives no one-sentence reason"},
		}},
		{ID: "20261211T150000Z-JOF", Symbol: "JOF", NoteAt: at.Add(-24 * time.Hour), Proposer: theory.Proposer{Provider: "codex", PromptSHA256: "cd34"}, RecordedAt: at, Theories: []theory.Theory{
			kept(1, "dropped_rule", "weekly", "JOF"),
			kept(2, "failed_once", "weekly", "JOF"),
			kept(3, "two_attempts", "daily", "JOF"),
			{Number: 4, Spec: spec, Symbols: []string{"JOF"}, Reason: "Same as before.", Evidence: []string{"P1"}, Status: theory.Dropped, Dropped: "it repeats theory 20261210T150000Z-LEE/1, the same rule on the same stocks", Repeats: &ref},
		}},
		{ID: "20261210T150000Z-LEE", Symbol: "LEE", NoteAt: at.Add(-48 * time.Hour), Proposer: proposer, RecordedAt: at, Theories: []theory.Theory{
			kept(1, "repeat_rule", "weekly", "LEE"),
			kept(2, "repeat_unnamed", "weekly", "LEE"),
			kept(3, "no_verdict", "weekly", "LEE"),
			kept(4, "data_drop", "weekly", "LEE"),
			kept(5, "in_trial", "weekly", "LEE"),
			kept(6, "trial_passed", "weekly", "LEE"),
		}},
		{ID: "20261209T150000Z-LEO", Symbol: "LEO", NoteAt: at.Add(-72 * time.Hour), Proposer: proposer, RecordedAt: at, Theories: []theory.Theory{
			kept(1, "trial_failed", "daily", "LEO"),
			kept(2, "trial_aborted", "daily", "LEO"),
			kept(3, "not_kept_record", "daily", "LEO"),
			kept(4, "odd_stage", "daily", "LEO"),
		}},
	}
	full := map[string]theory.Set{}
	for _, s := range sets[:2] {
		set := theory.Set{ID: s.ID, Schema: "mantik-theory-set-v1", Symbol: s.Symbol, NoteAt: s.NoteAt, Proposer: s.Proposer, Summary: "A summary.", Theories: s.Theories, RecordedAt: s.RecordedAt,
			Evidence: []theory.Fact{{ID: "P1", Kind: "price", At: "2026-12-11", Source: "alpaca", Text: "LEE closed down 4%."}, {ID: "N2", Kind: "news", Source: "benzinga", Text: "Insiders bought $200,000 of LEE."}}}
		full[s.ID] = set
	}

	check := func(set string, n, attempt int, status, reason string, s *float64, mutate func(*theory.Check)) theory.Check {
		c := theory.Check{Schema: "mantik-theory-check-v1", SetID: set, Number: n, Attempt: attempt, Symbol: "LEE", Name: "n", Status: status, Reason: reason, Score: s, CheckedAt: at,
			Inputs: theory.CheckInputs{Cash: "1000.00", Account: "cash", Unlevered: true, CutoffNote: "no cutoff published", Warmup: 5, Trials: nil}}
		if mutate != nil {
			mutate(&c)
		}
		return c
	}
	withResults := func(c *theory.Check) {
		c.Inputs.From, c.Inputs.To, c.Inputs.Sessions = "2021-12-13", "2026-12-11", 1255
		c.Inputs.BarRule, c.Inputs.ActionRule, c.Inputs.Splits, c.Inputs.Dividends = "adjusted bars, known at the close", "known on the ex date", 1, 20
		c.Inputs.DataSHA256 = "0123abcd"
		c.Inputs.Trials = []string{"trial-1"}
		c.Results = &theory.CheckResults{
			Base:         theory.Run{Role: "base", NetReturn: "0.1234", Sessions: 1255, Sharpe: score(0.0625), MaxDrawdown: "0.2", Fills: 40, CashDays: 300, SlippageBps: "5.00"},
			Stress:       theory.Run{Role: "stress", NetReturn: "-0.01", Sessions: 1255, MaxDrawdown: "not a number", Fills: 40, SlippageBps: "10"},
			Neighbours:   []theory.Run{{Role: "neighbour", Change: "windows halved", Skipped: "the rule has no window"}, {}},
			Years:        []theory.Year{{Year: 2025, Sessions: 250, NetReturn: "0.05"}, {Year: 2026, Sessions: 1, NetReturn: "-0.001"}},
			Whole:        theory.Period{From: "2021-12-13", To: "2026-12-11", Sessions: 1255, NetReturn: "0.1234", Sharpe: score(0.0625)},
			BeforeCutoff: theory.Period{},
			AfterCutoff:  theory.Period{From: "2025-01-02", To: "2026-12-11", Sessions: 3, NetReturn: "0.01", Unavailable: "too few sessions"},
			Deflated:     theory.Deflated{Value: score(0.97), Theories: 1, TrialSharpeSD: 0.5},
		}
	}
	checks := []theory.Check{
		check("20261212T041445Z-LEE", 2, 1, theory.Lead, "it passed the filter", score(0.9712345), withResults),
		check("20261212T041445Z-LEE", 3, 1, theory.Lead, "it passed the filter", nil, nil),
		check("20261211T150000Z-JOF", 1, 1, theory.Dropped, "it never traded", nil, nil),
		check("20261211T150000Z-JOF", 2, 1, "failed", "Alpaca timed out", nil, nil),
		check("20261211T150000Z-JOF", 3, 1, "failed", "Alpaca timed out", nil, nil),
		check("20261211T150000Z-JOF", 3, 2, "failed", "Alpaca timed out again", nil, nil),
	}
	rec := func(set string, number int, stage, reason string, mutate func(*theoryrecord.Record)) theoryrecord.Record {
		r := theoryrecord.Record{SetID: set, Number: number, Symbol: "LEE", NoteAt: at, Proposer: proposer, Stage: stage, Reason: reason, Rule: "rule-" + stage}
		if mutate != nil {
			mutate(&r)
		}
		return r
	}
	lee := "20261210T150000Z-LEE"
	trial := &theoryrecord.Trial{ID: "ftr-1/1", BookID: "trial-book", Attempt: 1, WindowStart: at.AddDate(0, 0, 3), WindowEnd: at.AddDate(0, 0, 190), OutcomeDeadline: at.AddDate(0, 0, 204), AdmittedAt: at}
	records := []theoryrecord.Record{
		rec(lee, 1, theoryrecord.Repeat, "it repeats theory 20261209T150000Z-LEO/1", func(r *theoryrecord.Record) {
			r.Repeats = &theory.Ref{SetID: "20261209T150000Z-LEO", Number: 1}
			r.Rule = ""
		}),
		rec(lee, 2, theoryrecord.Repeat, "it repeats an earlier theory", func(r *theoryrecord.Record) { r.Rule = "" }),
		rec(lee, 3, theoryrecord.Unchecked, "every check failed", func(r *theoryrecord.Record) {
			r.Checks = []theoryrecord.Check{{Attempt: 1, Status: "failed", CheckedAt: at}, {Attempt: 2, Status: "failed", CheckedAt: at}, {Attempt: 3, Status: "failed", CheckedAt: at}}
		}),
		rec(lee, 4, theoryrecord.Unchecked, "the check dropped it for its data", func(r *theoryrecord.Record) {
			r.Checks = []theoryrecord.Check{{Attempt: 1, Status: theory.Dropped, DataDrop: true, CheckedAt: at}}
		}),
		rec(lee, 5, theoryrecord.InTrial, "its forward trial is running", func(r *theoryrecord.Record) {
			r.Checks = []theoryrecord.Check{{Attempt: 1, Status: theory.Lead, Score: score(1.2), CheckedAt: at}}
			r.Trial = trial
		}),
		rec(lee, 6, theoryrecord.Passed, "its forward trial passed", func(r *theoryrecord.Record) {
			r.Checks = []theoryrecord.Check{{Attempt: 1, Status: theory.Lead, CheckedAt: at}}
			r.Trial = trial
			r.Outcome = &theoryrecord.Outcome{Status: "passed", Reason: "forward t above the level", At: at.AddDate(0, 0, 204)}
		}),
		rec("20261209T150000Z-LEO", 1, theoryrecord.Failed, "its forward trial failed", func(r *theoryrecord.Record) {
			r.Trial = trial
			r.Outcome = &theoryrecord.Outcome{Status: "failed", Reason: "forward t below the level", At: at.AddDate(0, 0, 204)}
		}),
		rec("20261209T150000Z-LEO", 2, theoryrecord.Aborted, "an outage ended its trial", func(r *theoryrecord.Record) {
			r.Trial = trial
			r.Outcome = &theoryrecord.Outcome{Status: "aborted_operational", Reason: "the service was down", At: at.AddDate(0, 0, 10)}
		}),
		rec("20261209T150000Z-LEO", 3, theoryrecord.NotKept, "it was dropped when proposed", func(r *theoryrecord.Record) { r.Rule = "" }),
		// A stage this code does not know falls back to the history check.
		rec("20261209T150000Z-LEO", 4, "something_new", "a stage from a later release", nil),
		// The record of a theory with a lead's check: the record's stage wins over the check.
		rec("20261212T041445Z-LEE", 2, theoryrecord.Lead, "it passed the history check", nil),
	}

	outcomes := theory.Outcomes{Schema: theory.OutcomesSchema, AsOf: at, Investigations: 4, Limited: true, Proposed: 18, NotKept: 2, Repeats: 2,
		Kept:     theory.OutcomeCounts{Tried: 14, Waiting: 4, Unchecked: 2, CheckDropped: 1, Leads: 2, InTrial: 1, TrialPassed: 2, TrialFailed: 1, TrialAborted: 1},
		Kinds:    []theory.OutcomeRow{{Value: "expression", OutcomeCounts: theory.OutcomeCounts{Tried: 12, Waiting: 4, Leads: 2}}, {Value: "trend", OutcomeCounts: theory.OutcomeCounts{Tried: 2, TrialPassed: 2}}},
		Signals:  []theory.OutcomeRow{{Value: "return", OutcomeCounts: theory.OutcomeCounts{Tried: 9, Waiting: 3, InTrial: 1}}},
		Cadences: []theory.OutcomeRow{{Value: "daily", OutcomeCounts: theory.OutcomeCounts{Tried: 5, TrialFailed: 1}}, {Value: "weekly", OutcomeCounts: theory.OutcomeCounts{Tried: 9, Unchecked: 2}}},
	}
	empty := theory.Outcomes{Schema: theory.OutcomesSchema, AsOf: at, Investigations: 1, Proposed: 1, NotKept: 1}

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
	rows := func(p tuiPane, timeColumn int) []row {
		out := []row{}
		for _, r := range p.rows {
			got := row{Key: r.key}
			for i, c := range r.cells {
				if i == timeColumn { // times are written by the browser in its own zone
					c.text = ""
				}
				one := cell{Text: c.text, Tone: toneName[c.tone]}
				if c.numeric {
					one.Num = &c.num
				}
				got.Cells = append(got.Cells, one)
			}
			out = append(out, got)
		}
		return out
	}
	type recordText struct {
		Facts [][2]string `json:"facts"`
		Note  string      `json:"note"`
	}
	type detailText struct {
		Title    string          `json:"title"`
		Reason   string          `json:"reason"`
		Facts    [][2]string     `json:"facts"`
		Spec     string          `json:"spec"`
		Evidence []string        `json:"evidence"`
		Check    theoryCheckText `json:"check"`
		Record   *recordText     `json:"record"`
	}
	type outcomeDetail struct {
		Title string      `json:"title"`
		Facts [][2]string `json:"facts"`
		Note  string      `json:"note"`
	}

	checkMap, recordMap := latestTheoryChecks(checks), theoryRecordsByKey(records)
	pane := theoriesPane(sets, checkMap, recordMap, nil)
	keptCount := 0
	for _, s := range sets {
		for _, th := range s.Theories {
			if th.Status != theory.Dropped {
				keptCount++
			}
		}
	}
	details := map[string]detailText{}
	for _, s := range sets {
		for _, th := range s.Theories {
			key := theoryCheckKey(s.ID, th.Number)
			d := detailText{Title: theoryTitle(s.Symbol, th), Reason: th.Reason, Facts: theoryFacts(s.Proposer, th), Spec: theorySpecText(th),
				Evidence: theoryEvidenceText(th, full[s.ID].Evidence), Check: theoryCheckParts(th, checkMap[key])}
			if r := recordMap[key]; r != nil {
				facts, note := theoryRecordText(r)
				d.Record = &recordText{Facts: facts, Note: note}
			}
			details[key] = d
		}
	}
	outcomeDetails := map[string]outcomeDetail{}
	outcomePane := theoryOutcomesPane(outcomes)
	for _, r := range outcomePane.rows {
		v := r.value.(theory.OutcomeRow)
		by := r.cells[0].text
		outcomeDetails[r.key] = outcomeDetail{Title: by + ": " + v.Value, Facts: theoryOutcomeFacts(v.OutcomeCounts), Note: theoryOutcomesNote}
	}

	input := map[string]any{"sets": sets, "full": full, "checks": checks, "records": records, "outcomes": outcomes, "empty_outcomes": empty}
	expected := map[string]any{
		"theories":       map[string]any{"head": theoriesHead(keptCount, len(sets)), "rows": rows(pane, 0)},
		"details":        details,
		"outcomes":       map[string]any{"head": theoryOutcomesHead(outcomes), "rows": rows(outcomePane, -1)},
		"outcomeDetails": outcomeDetails,
		"emptyOutcomes":  map[string]any{"head": theoryOutcomesHead(empty), "rows": rows(theoryOutcomesPane(empty), -1)},
		"checkNote":      theoryCheckNote,
	}

	for name, value := range map[string]any{"theories.json": input, "theories-rows.json": expected} {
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
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebTheoriesFixture ./internal/cli", name)
		}
	}
}
