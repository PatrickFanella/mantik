package web

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/hostjob"
	"git.subcult.tv/subculture-collective/mantik/internal/loopbacktest"
)

// runsHarness is a jobs harness whose service lists the paper books given and
// whose state directory is its own.
func runsHarness(t *testing.T, books string) (*jobsHarness, string, string) {
	t.Helper()
	h := newJobsHarness(t)
	service := httptest.NewServer(loopbacktest.GoClientOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Header.Get("Authorization") != "Bearer "+testToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.URL.Path == "/v1/trading-records" {
			_, _ = io.WriteString(w, `{"books":`+books+`}`)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	})))
	t.Cleanup(service.Close)
	u, _ := url.Parse(service.URL)
	dir := filepath.Join(t.TempDir(), "state")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	cfg := h.server.cfg
	cfg.Service, cfg.StateDir = u, dir
	var err error
	if h.server, err = New(cfg); err != nil {
		t.Fatal(err)
	}
	return h, service.URL, dir
}

func lastRun(h *jobsHarness) *hostjob.Job {
	jobs := h.jobs.Jobs()
	return jobs[len(jobs)-1]
}

func TestWebRunsInvestigate(t *testing.T) {
	h, service, dir := runsHarness(t, `[]`)
	started := h.start(`{"kind":"investigate","symbol":" aapl ","question":"why did\nit  fall this week?","writer":"codex"}`)
	if started["title"] != "Investigating AAPL" {
		t.Errorf("title %v", started["title"])
	}
	want := []string{h.server.cfg.Binary, "investigate", "AAPL", "--api-url", service, "--writer", "codex", "--dir", filepath.Join(dir, "investigations"), "--question", "why did it fall this week?"}
	if got := lastRun(h).Argv; !slices.Equal(got, want) {
		t.Errorf("argv %q, want %q", got, want)
	}
	if out := h.wait(started["id"].(float64)); out["state"] != "done" {
		t.Errorf("%v", out)
	}

	// The writer is claude when left out, there is no --question without one,
	// and "none" collects the facts only.
	h.start(`{"kind":"investigate","symbol":"BRK.B"}`)
	want = []string{h.server.cfg.Binary, "investigate", "BRK.B", "--api-url", service, "--writer", "claude", "--dir", filepath.Join(dir, "investigations")}
	if got := lastRun(h).Argv; !slices.Equal(got, want) {
		t.Errorf("argv %q, want %q", got, want)
	}
	h.start(`{"kind":"investigate","symbol":"SPY","writer":"none","title":"Facts about SPY"}`)
	if got := lastRun(h); got.Title != "Facts about SPY" || got.Argv[6] != "none" {
		t.Errorf("%q %q", got.Title, got.Argv)
	}
	if strings.Contains(strings.Join(lastRun(h).Argv, " "), testToken) {
		t.Error("the service token is in the run's arguments")
	}
}

func TestWebRunsInvestigateRefuses(t *testing.T) {
	h, _, _ := runsHarness(t, `[]`)
	for _, body := range []string{
		`{"kind":"investigate"}`,
		`{"kind":"investigate","symbol":""}`,
		`{"kind":"investigate","symbol":"AAPL MSFT"}`,
		`{"kind":"investigate","symbol":"AAPL,MSFT"}`,
		`{"kind":"investigate","symbol":"-AAPL"}`,
		`{"kind":"investigate","symbol":"--writer"}`,
		`{"kind":"investigate","symbol":"AAPL;id"}`,
		`{"kind":"investigate","symbol":"1AAPL"}`,
		`{"kind":"investigate","symbol":"ABCDEFGHIJKLMNOPQ"}`,
		`{"kind":"investigate","symbol":"AAPL","writer":"nobody"}`,
		`{"kind":"investigate","symbol":"AAPL","writer":"--model"}`,
		`{"kind":"investigate","symbol":"AAPL","question":"` + strings.Repeat("x", 501) + `"}`,
		`{"kind":"investigate","symbol":"AAPL","command":"version"}`,
		`{"kind":"investigate","symbol":"AAPL","arguments":"--dir /etc"}`,
		`{"kind":"investigate","symbol":"AAPL","settings":"/etc/passwd"}`,
		`{"kind":"investigate","symbol":"AAPL","unit":"mantik-qual-collect.service"}`,
		`{"kind":"investigate","symbol":"AAPL","verb":"start"}`,
		`{"kind":"investigate","symbol":"AAPL","confirmed":true}`,
		`{"kind":"investigate","symbol":"AAPL","title":"` + strings.Repeat("x", 81) + `"}`,
		`{"kind":"research","symbol":"AAPL"}`,
		`{"kind":"research","question":"why?"}`,
		`{"kind":"research","writer":"claude"}`,
		`{"kind":"research","arguments":"--max 10"}`,
		`{"kind":"research","dir":"/etc"}`,
		`{"kind":"daily-brief","symbol":"AAPL"}`,
		`{"kind":"daily-brief","book":"other-book"}`,
		`{"kind":"daily-brief","arguments":"--outbox /etc"}`,
		`{"kind":"mantik","command":"version","symbol":"AAPL"}`,
		`{"kind":"mantik","command":"investigate","question":"why?"}`,
		`{"kind":"systemctl","verb":"start","unit":"mantik-qual-collect.service","writer":"claude"}`,
		`{"kind":"journalctl","unit":"mantik-qual-collect.service","symbol":"AAPL"}`,
	} {
		code, out := h.call("POST", "/api/jobs", body)
		if code != http.StatusBadRequest || out["code"] == nil || out["error"] == nil {
			t.Errorf("%s: %d %v", body, code, out)
		}
	}
	if n := len(h.jobs.Jobs()); n != 0 {
		t.Fatalf("refused requests started %d runs", n)
	}
}

func TestWebRunsResearch(t *testing.T) {
	h, service, dir := runsHarness(t, `[]`)
	started := h.start(`{"kind":"research"}`)
	if started["title"] != "Researching what is due" {
		t.Errorf("title %v", started["title"])
	}
	want := []string{h.server.cfg.Binary, "research", "--api-url", service, "--dir", dir}
	if got := lastRun(h).Argv; !slices.Equal(got, want) {
		t.Errorf("argv %q, want %q", got, want)
	}
	if out := h.wait(started["id"].(float64)); out["state"] != "done" {
		t.Errorf("%v", out)
	}
}

func TestWebRunsDailyBrief(t *testing.T) {
	h, service, dir := runsHarness(t, `[{"id":"book-1"},{"id":"book-2"}]`)
	started := h.start(`{"kind":"daily-brief"}`)
	if started["title"] != "Writing today's brief" {
		t.Errorf("title %v", started["title"])
	}
	// 12:00 UTC on 2026-12-12 is the same day in New York.
	want := []string{h.server.cfg.Binary, "daily-brief", "--url", service, "--book", "book-1", "--date", "2026-12-12", "--outbox", filepath.Join(dir, "briefs")}
	if got := lastRun(h).Argv; !slices.Equal(got, want) {
		t.Errorf("argv %q, want %q", got, want)
	}
	info, err := os.Stat(filepath.Join(dir, "briefs"))
	if err != nil || !info.IsDir() || info.Mode().Perm() != 0o700 {
		t.Errorf("the briefs directory: %v %v", info, err)
	}
	h.wait(started["id"].(float64))

	// Before 5:00 UTC it is still the day before in New York.
	h.now = h.now.Add(-9 * time.Hour)
	h.start(`{"kind":"daily-brief"}`)
	if got := lastRun(h).Argv[7]; got != "2026-12-11" {
		t.Errorf("date %q", got)
	}
}

func TestWebRunsDailyBriefNeedsAPaperBook(t *testing.T) {
	h, _, dir := runsHarness(t, `[]`)
	code, out := h.call("POST", "/api/jobs", `{"kind":"daily-brief"}`)
	if code != http.StatusBadRequest || out["code"] != "no_book" || out["error"] != "There is no paper book yet." {
		t.Errorf("%d %v", code, out)
	}
	if _, err := os.Stat(filepath.Join(dir, "briefs")); err == nil {
		t.Error("a refused brief made the briefs directory")
	}

	h, _, _ = runsHarness(t, `[{"id":"--outbox"}]`)
	if code, out := h.call("POST", "/api/jobs", `{"kind":"daily-brief"}`); code != http.StatusBadGateway || out["code"] != "host_unreadable" {
		t.Errorf("a book name that is no book ID: %d %v", code, out)
	}
	if n := len(h.jobs.Jobs()); n != 0 {
		t.Fatalf("refused requests started %d runs", n)
	}
}

func TestWebRunsNeedAStateDirectory(t *testing.T) {
	h := newJobsHarness(t) // no StateDir
	for _, body := range []string{`{"kind":"investigate","symbol":"AAPL"}`, `{"kind":"research"}`, `{"kind":"daily-brief"}`} {
		if code, out := h.call("POST", "/api/jobs", body); code != http.StatusBadRequest || out["code"] != "not_allowed" {
			t.Errorf("%s: %d %v", body, code, out)
		}
	}
}
