package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/web"
)

// TestWebJobsFixture writes runs as GET /api/jobs lists them and the cells
// jobCells makes of them. The web app's tests read both files and expect its
// Runs › Output to give the same rows, states, tones and run times. Run with
// UPDATE_WEB_FIXTURES=1 to rewrite them.
func TestWebJobsFixture(t *testing.T) {
	now := time.Date(2026, 12, 12, 20, 44, 0, 0, time.UTC)
	at := func(d time.Duration) time.Time { return now.Add(-d) }
	jobs := []web.JobView{
		{ID: 5, Title: "mantik version", Command: "mantik version --format json", State: "running", Started: at(75*time.Second + 250*time.Millisecond)},
		{ID: 4, Title: "Stop mantik-supervisor.service", Command: "systemctl --user stop mantik-supervisor.service", State: "failed", Started: at(10 * time.Minute), Ended: at(5 * time.Minute), Error: "stopped"},
		{ID: 3, Title: "mantik incubation", Command: "mantik incubation --action run", State: "failed", Started: at(2 * time.Hour), Ended: at(2*time.Hour - 400*time.Millisecond), Error: "exit status 1"},
		{ID: 2, Title: "Collector\tlog", Command: "journalctl --user --no-pager --lines=200 --unit mantik-qual-collect.service", State: "done", Started: at(26 * time.Hour), Ended: at(26*time.Hour - 3723600*time.Millisecond)},
		{ID: 1, Title: "mantik book", Command: "mantik book", State: "done", Started: at(48 * time.Hour), Ended: at(48 * time.Hour)},
	}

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
	var rows []row
	for _, j := range jobs {
		got := row{Key: strconv.Itoa(j.ID)}
		for i, c := range jobCells(j.Title, j.Started, j.Ended, j.Error != "", now) {
			if i == 0 { // times are written by the browser in its own zone
				c.text = ""
			}
			out := cell{Text: c.text, Tone: toneName[c.tone]}
			if c.numeric {
				out.Num = &c.num
			}
			got.Cells = append(got.Cells, out)
		}
		rows = append(rows, got)
	}

	files := map[string]any{
		"jobs.json":      map[string][]web.JobView{"jobs": jobs},
		"jobs-rows.json": map[string]any{"now": now, "rows": rows},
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
			t.Errorf("web/src/sections/testdata/%s is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebJobsFixture ./internal/cli", name)
		}
	}
}
