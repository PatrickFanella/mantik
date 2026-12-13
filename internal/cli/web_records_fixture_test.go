package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// The web app's Records › Opened guesses columns for any answer the way the
// terminal app does (guessColumns, recordPane and openedPane). This test
// writes answers of several shapes and what Go makes of each to
// web/src/sections/testdata/, and records.test.ts expects the TypeScript port
// to give the same columns, keys, cells, tones and order. Times are written
// without their text, because each side writes them in its own zone. Run with
// UPDATE_WEB_FIXTURES=1 to rewrite the files.

type webRecordCase struct {
	Name   string          `json:"name"`
	Path   string          `json:"path"`
	Answer json.RawMessage `json:"answer"`
	// Columns and NewestFirst make a pane the way a section that chooses its
	// columns does (recordsOf); without Columns the pane guesses them.
	Columns     []webRecordColumn `json:"columns,omitempty"`
	NewestFirst bool              `json:"newest_first,omitempty"`
	List        string            `json:"list,omitempty"` // the field recordsOf reads, when the case is not an opened path
}

type webRecordColumn struct {
	Title    string `json:"title"`
	Width    int    `json:"width,omitempty"`
	Optional bool   `json:"optional,omitempty"`
	Path     string `json:"path"`
}

type webRecordCell struct {
	Text string   `json:"text"`
	Tone string   `json:"tone"`
	Num  *float64 `json:"num,omitempty"`
}

type webRecordRow struct {
	Key   string          `json:"key"`
	Cells []webRecordCell `json:"cells"`
}

type webRecordWant struct {
	Kind    string            `json:"kind"` // "table" or "page"
	List    string            `json:"list,omitempty"`
	Guessed []webRecordColumn `json:"guessed,omitempty"`
	Columns []webRecordColumn `json:"columns,omitempty"`
	Rows    []webRecordRow    `json:"rows,omitempty"`
}

func webRecordCases() []webRecordCase {
	raw := func(s string) json.RawMessage { return json.RawMessage(s) }
	return []webRecordCase{
		{Name: "decisions", Path: "/v1/paper-decisions", Answer: raw(`{"count": 3, "records": [
			{"id": "decision-1", "action": "enter", "status": "finalized", "symbol": "SPY", "at": "2026-12-10T14:30:00Z", "hash": "0123456789abcdef0123456789abcdef01234567"},
			{"id": "decision-2", "action": "hold", "status": "finalized", "symbol": "QQQ", "at": "2026-12-11T14:30:00.123456789Z"},
			{"id": "decision-3", "action": "exit", "status": "failed", "symbol": "IWM", "at": "2026-12-12T14:30:00Z"}],
			"capacity": 20, "note": "the rest of the answer"}`)},
		{Name: "no id", Path: "/v1/cases", Answer: raw(`{"routing": [
			{"case_id": "case-a", "receiver_id": "receiver-1", "kind": "news", "state": "open", "title": "A short title", "schema": "case-v1", "opened_at": "2026-12-01T00:00:00Z"},
			{"case_id": "case-b", "receiver_id": "receiver-1", "kind": "filing", "state": "resolved", "title": "Another", "schema": "case-v1", "opened_at": "2026-12-02T00:00:00Z"}]}`)},
		{Name: "leaf kinds", Path: "/v1/anything", Answer: raw(`{"items": [
			{"id": "x-1", "state": "ready", "accent": "ééééééééééééééééééééé", "ok": true, "missing": null, "count": 42, "ratio": 0.25, "big": 12345678, "blank": "", "long": "this text is forty or more characters long, so it is not picked", "tags": ["a", "b"], "empty_tags": [], "nested": {"deep": {"deeper": {"deepest": "x"}}, "inner": "text"}, "runs": [{"n": 1}, {"n": 2}], "empty_object": {}, "free text": "spaces\tand\ttabs", "first": "one", "second": "two", "third": "three", "when": "2026-12-12T20:44:00Z"},
			{"id": "x-2", "state": "failed", "ok": false, "count": 7, "first": "uno", "when": "0001-01-01T00:00:00Z"},
			{"id": "x-3", "state": "Open", "count": -3.5, "first": "tres", "when": "2026-12-12T20:44:00+02:00"},
			{"id": "x-4", "state": "none", "count": 1e+21, "first": "", "when": null},
			{"id": "x-5", "state": "pending", "count": 0, "first": "Ünïcödé text of a modest length", "when": "2026-12-12"}]}`)},
		{Name: "duplicate keys", Path: "/v1/dupes", Answer: raw(`{"records": [{"id": "same", "status": "a"}, {"id": "same", "status": "b"}, {"id": "same", "status": "c"}, {"id": "other", "status": "d"}, {"id": "—", "status": "e"}]}`)},
		{Name: "no columns to guess", Path: "/v1/deep", Answer: raw(`{"records": [{"deep": {"a": {"b": {"c": 1}}}}, {"deep": {"a": {"b": {"c": 2}}}}]}`)},
		{Name: "chosen columns, time first", Path: "/v1/times", List: "records", Columns: []webRecordColumn{{Title: "When", Width: 13, Path: "at"}, {Title: "Name", Path: "name"}}, Answer: raw(`{"records": [{"at": "2026-12-01T10:00:00Z", "name": "one"}, {"at": "2026-12-02T10:00:00Z", "name": "two"}]}`)},
		{Name: "first record decides", Path: "/v1/uneven", Answer: raw(`{"records": [{"id": "a"}, {"id": "b", "status": "ready", "extra": "ignored"}, {"other": "x"}]}`)},
		{Name: "two lists", Path: "/v1/two", Answer: raw(`{"small": [{"id": "s1"}, {"id": "s2"}], "big": [{"id": "b1"}, {"id": "b2"}, {"id": "b3"}], "tie": [{"id": "t1"}, {"id": "t2"}, {"id": "t3"}], "names": ["x", "y", "z", "w"], "empty": [], "meta": {"total": 3}}`)},
		{Name: "one record", Path: "/v1/single", Answer: raw(`{"records": [{"id": "only"}], "total": 1}`)},
		{Name: "a list only", Path: "/v1/list", Answer: raw(`[{"id": "a"}, {"id": "b"}]`)},
		{Name: "an object", Path: "/v1/status", Answer: raw(`{"status": "ready", "version": "v0.1.26"}`)},
		{Name: "nothing to guess", Path: "/v1/scalars", Answer: raw(`{"records": [[1, 2], [3, 4]], "n": 2}`)},
		{Name: "plain text", Path: "/v1/plain", Answer: raw(`{"records": [{"id": "p-1", "title": "line one\nline two‮\u0007 end"}, {"id": "p-2", "title": "  padded   words  "}]}`)},
		{Name: "chosen columns, every kind of value", Path: "/v1/values", List: "records", Columns: []webRecordColumn{
			{Title: "Count", Path: "count"}, {Title: "Ratio", Path: "ratio"}, {Title: "Large", Path: "large"}, {Title: "Flag", Path: "ok"}, {Title: "Tags", Path: "tags"}, {Title: "Runs", Path: "runs"}, {Title: "Nested", Path: "nested"}, {Title: "Empty", Path: "empty_object"}, {Title: "Missing", Path: "missing"}, {Title: "Hash", Path: "hash"}, {Title: "Word", Path: "word"}},
			Answer: raw(`{"records": [
				{"count": 42, "ratio": 0.25, "large": 1e+21, "ok": true, "tags": ["a", "b"], "runs": [{"n": 1}, {"n": 2}, {"n": 3}], "nested": {"a": 1}, "empty_object": {}, "missing": null, "hash": "0123456789abcdef0123456789abcdef01234567", "word": "Ready"},
				{"count": -3.5, "ratio": 0, "large": 1e-7, "ok": false, "tags": [], "runs": [], "nested": {}, "empty_object": {}, "hash": "xyz", "word": "FAILED"},
				{"count": "n/a", "ratio": 12345678, "ok": "yes", "tags": [["x"]], "runs": [1, 2], "word": "not_configured"}]}`)},
		{Name: "chosen columns, newest first", Path: "/v1/paper-decisions", List: "records", NewestFirst: true, Columns: []webRecordColumn{
			{Title: "Record", Width: 12, Path: "record"}, {Title: "ID", Path: "id|decision_id|outcome_id|command.id"}, {Title: "Action", Width: 14, Optional: true, Path: "action|status|outcome|command.action"}, {Title: "When", Width: 13, Path: "at|finalized_at|recorded_at|created_at|decided_at"}},
			Answer: raw(`{"records": [
				{"record": "decision", "id": "d-1", "action": "enter", "at": "2026-12-10T14:30:00Z"},
				{"record": "outcome", "outcome_id": "o-2", "status": "passed", "recorded_at": "2026-12-11T14:30:00Z"},
				{"record": "decision", "command": {"id": "c-3", "action": "exit"}, "created_at": "2026-12-12T14:30:00Z"},
				{"record": "decision", "id": "", "decision_id": "d-4", "status": "failed"}]}`)},
	}
}

func webRecordColumns(columns []recordColumn) []webRecordColumn {
	var out []webRecordColumn
	for _, c := range columns {
		out = append(out, webRecordColumn{Title: c.title, Width: c.width, Optional: c.optional, Path: c.path})
	}
	return out
}

func webRecordPaneRows(pane tuiPane) []webRecordRow {
	toneName := map[tone]string{toneNone: "none", toneDim: "dim", toneGood: "good", toneBad: "bad", toneWarn: "warn"}
	var rows []webRecordRow
	for _, r := range pane.rows {
		row := webRecordRow{Key: r.key}
		for _, c := range r.cells {
			cell := webRecordCell{Text: c.text, Tone: toneName[c.tone]}
			if c.numeric {
				cell.Num = &c.num
			}
			if c.tone == toneDim && c.numeric { // a time: the browser writes it in its own zone
				cell.Text = ""
			}
			row.Cells = append(row.Cells, cell)
		}
		rows = append(rows, row)
	}
	return rows
}

func webRecordWantFor(t *testing.T, c webRecordCase) webRecordWant {
	t.Helper()
	v, err := decodeOrdered(c.Answer)
	if err != nil {
		t.Fatalf("%s: %v", c.Name, err)
	}
	if c.List != "" { // a section that chooses its columns
		items, _ := jsonPath(v, c.List).([]any)
		var columns []recordColumn
		for _, col := range c.Columns {
			columns = append(columns, recordColumn{tuiColumn{title: col.Title, width: col.Width, optional: col.Optional}, col.Path})
		}
		pane := recordPane(items, columns, c.NewestFirst, "nothing")
		return webRecordWant{Kind: "table", Columns: webRecordColumns(columns), Rows: webRecordPaneRows(pane)}
	}
	pane := openedPane(c.Path, v)
	if pane.page != nil {
		return webRecordWant{Kind: "page"}
	}
	var list string
	if o, ok := v.(jsonObjectValue); ok {
		best := 0
		for _, f := range o {
			if l, ok := f.value.([]any); ok && len(l) > best {
				if _, object := l[0].(jsonObjectValue); object {
					best, list = len(l), f.key
				}
			}
		}
	}
	items, _ := jsonPath(v, list).([]any)
	return webRecordWant{Kind: "table", List: list, Guessed: webRecordColumns(guessColumns(items)), Rows: webRecordPaneRows(pane)}
}

func TestWebRecordsFixture(t *testing.T) {
	cases := webRecordCases()
	want := map[string]webRecordWant{}
	for _, c := range cases {
		want[c.Name] = webRecordWantFor(t, c)
	}
	for name, value := range map[string]any{"records-input.json": cases, "records.json": want} {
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
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebRecordsFixture ./internal/cli", name)
		}
	}
}
