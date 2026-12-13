package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// TestWebRunsFixture writes the runs of Runs › Start a run, as tuiRuns lists
// them: titles and descriptions in order. The web app's tests expect
// web/src/actions/runs.ts to list the same. Run with UPDATE_WEB_FIXTURES=1 to
// rewrite it.
func TestWebRunsFixture(t *testing.T) {
	type run struct {
		Title string `json:"title"`
		About string `json:"about"`
	}
	var runs []run
	for _, r := range tuiRuns() {
		runs = append(runs, run{r.title, r.about})
	}
	want, err := json.MarshalIndent(runs, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, '\n')
	path := filepath.Join("..", "..", "web", "src", "sections", "testdata", "runs.json")
	if os.Getenv("UPDATE_WEB_FIXTURES") != "" {
		if err := os.WriteFile(path, want, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Errorf("web/src/sections/testdata/runs.json is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebRunsFixture ./internal/cli")
	}
}
