package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// The web app's Research › Cases, News cases, Questions, Methods and Trials
// (web/src/sections/research-records.ts and trials.ts) copy the terminal
// app's. This test writes each list's service path, field, order, empty text
// and columns, and what Go makes of an answer, to web/src/sections/testdata/;
// research-records.test.ts expects its own specs and panes to give the same.
// Times are written without their text, because each side writes them in its
// own zone. Run with UPDATE_WEB_FIXTURES=1 to rewrite the files.

type webResearchColumn struct {
	Title    string `json:"title"`
	Width    int    `json:"width,omitempty"`
	Right    bool   `json:"right,omitempty"`
	Optional bool   `json:"optional,omitempty"`
	Path     string `json:"path,omitempty"`
}

type webResearchCase struct {
	Name        string              `json:"name"`
	Path        string              `json:"path"`
	List        string              `json:"list,omitempty"`
	NewestFirst bool                `json:"newest_first,omitempty"`
	Empty       string              `json:"empty"`
	Columns     []webResearchColumn `json:"columns,omitempty"` // none: guessed
	Answer      json.RawMessage     `json:"answer"`
}

type webResearchWant struct {
	Columns []webResearchColumn `json:"columns"`
	Rows    []webRecordRow      `json:"rows"`
}

func webResearchCases() []webResearchCase {
	raw := func(s string) json.RawMessage { return json.RawMessage(s) }
	spec := func(name string, l recordList, answer string) webResearchCase {
		c := webResearchCase{Name: name, Path: l.path, List: l.list, NewestFirst: l.newestFirst, Empty: l.empty, Answer: raw(answer)}
		for _, col := range l.columns {
			c.Columns = append(c.Columns, webResearchColumn{Title: col.title, Width: col.width, Right: col.right, Optional: col.optional, Path: col.path})
		}
		return c
	}
	return []webResearchCase{
		spec("cases", researchCases, `{"mode": "paper", "fixture": {"id": "fixture"}, "routing": [
			{"id": "case-1", "owner": "social:bluesky:alice", "case_key": "AAPL", "status": "open", "opened_at": "2026-12-10T14:30:00Z", "updated_at": "2026-12-10T15:00:00Z", "match_count": 3},
			{"id": "case-2", "owner": "sec:form4", "status": "resolved", "opened_at": "2026-12-11T14:30:00Z", "updated_at": "2026-12-11T16:00:00Z", "match_count": 12},
			{"id": "case-3", "owner": "", "status": "Failed", "opened_at": "2026-12-12T14:30:00Z", "updated_at": "0001-01-01T00:00:00Z", "match_count": 0},
			{"id": "case-1", "owner": "social:bluesky:bob", "status": "pending", "updated_at": "2026-12-12T20:00:00Z", "match_count": "n/a"}]}`),
		spec("cases, none", researchCases, `{"mode": "paper", "routing": []}`),
		spec("news cases", researchNewsCases, `{"cases": [
			{"id": "news-1", "state": "open", "symbol": "NVDA", "headline": "A short headline", "updated_at": "2026-12-10T14:30:00Z"},
			{"id": "news-2", "state": "resolved", "symbol": "AMD", "headline": "Another", "updated_at": "2026-12-11T14:30:00Z"},
			{"id": "news-3", "state": "failed", "symbol": "INTC", "headline": "A third", "updated_at": "2026-12-12T14:30:00Z"}]}`),
		spec("news cases, none", researchNewsCases, `{"cases": null}`),
		spec("questions", researchQuestions, `{"questions": [
			{"id": "q-1", "status": "open", "question": "Does the gap close?", "stocks": ["SPY"], "created_at": "2026-12-09T09:00:00Z"},
			{"id": "q-2", "status": "answered", "question": "Do filings lead price?", "created_at": "2026-12-10T09:00:00Z"},
			{"id": "q-3", "status": "open", "question": "Is volume enough?", "created_at": "2026-12-11T09:00:00Z"}]}`),
		spec("questions, one record", researchQuestions, `{"questions": [{"id": "q-1", "status": "open"}]}`),
		spec("methods", researchMethods, `{"methods": [
			{"id": "gap-fade", "definition": {"entry": {"kind": "signal", "evidenceclass": "backtest"}}},
			{"id": "insider-buy", "definition": {"entry": {"kind": "filter", "evidenceclass": "forward"}}},
			{"id": "bare"},
			{"id": "gap-fade", "definition": {"entry": {"kind": "signal"}}}]}`),
	}
}

func webResearchColumns(columns []tuiColumn, paths []string) []webResearchColumn {
	var out []webResearchColumn
	for i, c := range columns {
		col := webResearchColumn{Title: c.title, Width: c.width, Right: c.right, Optional: c.optional}
		if i < len(paths) {
			col.Path = paths[i]
		}
		out = append(out, col)
	}
	return out
}

func webTrialsFixtureInput() []storage.TrialListing {
	return []storage.TrialListing{
		{Family: "gap-fade", Starts: 3, Last: time.Date(2026, 12, 12, 14, 30, 0, 0, time.UTC)},
		{Family: "insider-buy", Starts: 12, Last: time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)},
		{Family: "family\twith  odd​ text", Starts: 0, Last: time.Time{}},
	}
}

func TestWebResearchRecordsFixture(t *testing.T) {
	cases := webResearchCases()
	want := map[string]webResearchWant{}
	for _, c := range cases {
		v, err := decodeOrdered(c.Answer)
		if err != nil {
			t.Fatalf("%s: %v", c.Name, err)
		}
		items, _ := jsonPath(v, c.List).([]any)
		var columns []recordColumn
		var paths []string
		for _, col := range c.Columns {
			columns = append(columns, recordColumn{tuiColumn{title: col.Title, width: col.Width, right: col.Right, optional: col.Optional}, col.Path})
		}
		pane := recordPane(items, columns, c.NewestFirst, c.Empty)
		for _, col := range columns {
			paths = append(paths, col.path)
		}
		w := webResearchWant{Columns: webResearchColumns(pane.columns, paths), Rows: webRecordPaneRows(pane)}
		if w.Rows == nil {
			w.Rows = []webRecordRow{}
		}
		want[c.Name] = w
	}

	trials := webTrialsFixtureInput()
	trialsPaneWant := trialsPane(trials)
	trialsOut := struct {
		Empty   string              `json:"empty"`
		Columns []webResearchColumn `json:"columns"`
		Rows    []webRecordRow      `json:"rows"`
	}{trialsPaneWant.empty, webResearchColumns(trialsPaneWant.columns, nil), webRecordPaneRows(trialsPaneWant)}
	emptyTrials := trialsPane(nil)

	input := map[string]any{"lists": cases, "trials": trials}
	output := map[string]any{"lists": want, "trials": trialsOut, "trials_empty": emptyTrials.empty}
	for name, value := range map[string]any{"research-records-input.json": input, "research-records.json": output} {
		out, err := json.MarshalIndent(value, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, '\n')
		path := filepath.Join("..", "..", "web", "src", "sections", "testdata", name)
		if os.Getenv("UPDATE_WEB_FIXTURES") != "" {
			if err := os.WriteFile(path, out, 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		got, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, out) {
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebResearchRecordsFixture ./internal/cli", name)
		}
	}
}
