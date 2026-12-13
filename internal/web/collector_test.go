package web

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/forward"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// collectorHost has a collector that ran four times, newest first, and a
// settings file.
type collectorHost struct {
	fakeHost
	cycles     []service.QualCycleRecord
	configured bool
}

func (h collectorHost) Cycles() ([]service.QualCycleRecord, error) { return h.cycles, nil }
func (h collectorHost) CollectorSetup() (string, bool) {
	return "/home/x/.config/mantik/qual-collect.env", h.configured
}

func newCollectorHarness(t *testing.T, host HostReader, answers map[string]any) (*harness, *homeService) {
	t.Helper()
	h := newHarness(t)
	svc := newHomeServer(t, answers)
	u, _ := url.Parse(svc.URL)
	var err error
	h.server, err = New(Config{Service: u, Token: testToken, Secret: h.secret, Host: host, App: fstest.MapFS{}, Log: slog.New(slog.NewTextHandler(&h.log, nil)), Now: func() time.Time { return h.now }})
	if err != nil {
		t.Fatal(err)
	}
	return h, svc
}

func collectorCycles() []service.QualCycleRecord {
	at := time.Date(2026, 12, 12, 14, 45, 0, 0, time.UTC)
	return []service.QualCycleRecord{
		{At: at.Add(72 * time.Hour), Status: "collected", DeclarationID: "window-1", PlanID: "plan-1", CycleID: "cycle-9"},
		{At: at.Add(48 * time.Hour), Status: "failed", Reason: "the quote feed\tis down", DeclarationID: "window-1", PlanID: "plan-1"},
		{At: at.Add(24 * time.Hour), Status: "missed", Reason: "no quote", DeclarationID: "window-1", PlanID: "plan-1"},
		{At: at, Status: "missed", Reason: "window closed", DeclarationID: "window-1", PlanID: "plan-1"},
	}
}

func collectorWindows() []forward.Record {
	r := forward.Record{}
	r.Declaration.ID = "window-1"
	r.Declaration.WindowStart = time.Date(2026, 12, 13, 14, 30, 0, 0, time.UTC)
	return []forward.Record{r}
}

func TestWebCollectorNeedsASessionAndOnlyReads(t *testing.T) {
	h, svc := newCollectorHarness(t, collectorHost{configured: true}, map[string]any{"/v1/trading-records": storage.TradingRecords{}})
	for _, method := range []string{"GET", "HEAD", "POST"} {
		w := h.do(method, "/api/collector", nil, map[string]string{"Accept": "application/json", "Sec-Fetch-Site": "same-origin"})
		if w.Code != http.StatusUnauthorized {
			t.Errorf("signed out, %s: %d %s", method, w.Code, w.Body)
		}
	}
	for _, method := range []string{"POST", "PUT", "DELETE"} {
		w := h.do(method, "/api/collector", nil, map[string]string{"Cookie": h.session(), "Sec-Fetch-Site": "same-origin"})
		if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD" {
			t.Errorf("%s: %d %v %s", method, w.Code, w.Header(), w.Body)
		}
	}
	if w := h.do("POST", "/api/collector", nil, map[string]string{"Cookie": h.session(), "Sec-Fetch-Site": "cross-site"}); w.Code != http.StatusForbidden {
		t.Errorf("from another origin: %d %s", w.Code, w.Body)
	}
	if n := len(svc.seen()); n != 0 {
		t.Fatalf("the service saw %d reads that were not answered", n)
	}
}

func TestWebCollectorListsRunsNewestFirst(t *testing.T) {
	h, svc := newCollectorHarness(t, collectorHost{cycles: collectorCycles(), configured: true}, map[string]any{"/v1/trading-records": storage.TradingRecords{Windows: collectorWindows()}})
	w := h.do("GET", "/api/collector", nil, map[string]string{"Cookie": h.session()})
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v %s", w.Code, w.Header(), w.Body)
	}
	var got Collector
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err, w.Body)
	}
	if !got.Configured || got.SettingsFile != "/home/x/.config/mantik/qual-collect.env" || len(got.Runs) != 4 {
		t.Fatalf("%+v", got)
	}
	type line struct {
		n                        int
		state, why, tone, window string
	}
	var runs []line
	for _, r := range got.Runs {
		runs = append(runs, line{r.Number, r.State, r.Why, r.Tone, r.Window})
	}
	want := []line{
		{4, "collected", "cycle-9", "good", "window-1"},
		{3, "failed", "the quote feed is down", "bad", "window-1"},
		{2, "missed", "no quote", "warn", "window-1"},
		// This run came before the window opened, so it missed nothing.
		{1, "too early", "The window was not open yet, so there was nothing to collect.", "dim", "window-1"},
	}
	if len(runs) != len(want) {
		t.Fatalf("%v", runs)
	}
	for i := range want {
		if runs[i] != want[i] {
			t.Errorf("run %d: %+v, want %+v", i, runs[i], want[i])
		}
	}
	if got.Runs[1].Record.PlanID != "plan-1" || got.Runs[1].Record.Status != "failed" {
		t.Errorf("the whole record is missing: %+v", got.Runs[1].Record)
	}
	if paths := svc.seen(); len(paths) != 1 || paths[0] != "/v1/trading-records" {
		t.Errorf("read %v", paths)
	}
}

func TestWebCollectorWithNoRunsIsAnEmptyList(t *testing.T) {
	h, _ := newCollectorHarness(t, collectorHost{}, map[string]any{"/v1/trading-records": storage.TradingRecords{}})
	w := h.do("GET", "/api/collector", nil, map[string]string{"Cookie": h.session()})
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"runs":[]`) || !strings.Contains(w.Body.String(), `"configured":false`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}

func TestWebCollectorSaysWhyItCannotRead(t *testing.T) {
	// The service does not answer the windows: the section fails, as the
	// terminal app's does.
	h, _ := newCollectorHarness(t, collectorHost{cycles: collectorCycles()}, map[string]any{"/v1/trading-records": nil})
	w := h.do("GET", "/api/collector", nil, map[string]string{"Cookie": h.session()})
	var body map[string]string
	if w.Code != http.StatusBadGateway || json.Unmarshal(w.Body.Bytes(), &body) != nil || body["code"] != "service_failed" || !strings.Contains(body["error"], "the test refuses") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}
