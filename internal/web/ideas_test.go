package web

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"git.subcult.tv/subculture-collective/mantik/internal/programme"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

func TestWebIdeasNeedsASessionAndOnlyReads(t *testing.T) {
	h, svc := newHomeHarness(t, homeAnswers())
	w := h.do("GET", "/api/ideas", nil, map[string]string{"Accept": "application/json", "Sec-Fetch-Site": "same-origin"})
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("signed out: %d %s", w.Code, w.Body)
	}
	cookie := h.session()
	for _, method := range []string{"POST", "PUT", "PATCH", "DELETE", "OPTIONS"} {
		w := h.do(method, "/api/ideas", strings.NewReader("{}"), map[string]string{"Cookie": cookie, "Sec-Fetch-Site": "same-origin"})
		if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD" {
			t.Errorf("%s: %d %v %s", method, w.Code, w.Header(), w.Body)
		}
	}
	if n := len(svc.seen()); n != 0 {
		t.Fatalf("the service saw %d reads for refused requests", n)
	}
}

func TestWebIdeasServesTheRegistriesAndTheRecordedRuns(t *testing.T) {
	answers := homeAnswers()
	run := storage.ProgrammeRun{Programme: programme.Programmes[0], Hypothesis: "some-idea", GateID: "gate-1", Outcome: &storage.ProgrammeOutcome{Status: "failed"}}
	answers["/v1/trading-records"] = storage.TradingRecords{Runs: []storage.ProgrammeRun{run}}
	h, _ := newHomeHarness(t, answers)
	w := h.do("GET", "/api/ideas", nil, map[string]string{"Cookie": h.session()})
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v %s", w.Code, w.Header(), w.Body)
	}
	var got Ideas
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err, w.Body)
	}
	if len(got.Programmes) != len(programme.Programmes) || len(got.Runs) != 1 || got.Runs[0].GateID != "gate-1" {
		t.Fatalf("programmes %d, runs %+v", len(got.Programmes), got.Runs)
	}
	for i, name := range programme.Programmes {
		registry, err := programme.LoadProgramme(name)
		if err != nil {
			t.Fatal(err)
		}
		if got.Programmes[i].Programme != registry.Programme || len(got.Programmes[i].Hypotheses) != len(registry.Hypotheses) || len(registry.Hypotheses) == 0 {
			t.Errorf("%s: %d ideas, registry has %d", name, len(got.Programmes[i].Hypotheses), len(registry.Hypotheses))
		}
	}
	if strings.Contains(w.Body.String(), "candidates") {
		t.Errorf("the answer carries the registries' executable recipes")
	}
}

func TestWebIdeasSaysWhenTheServiceCannotAnswer(t *testing.T) {
	answers := homeAnswers()
	delete(answers, "/v1/trading-records") // the service answers 404
	h, _ := newHomeHarness(t, answers)
	w := h.do("GET", "/api/ideas", nil, map[string]string{"Cookie": h.session()})
	var body map[string]string
	if w.Code != http.StatusNotFound || json.Unmarshal(w.Body.Bytes(), &body) != nil || body["error"] != "" {
		t.Errorf("not offered: %d %s", w.Code, w.Body)
	}
	answers["/v1/trading-records"] = nil // the service answers 500
	h, _ = newHomeHarness(t, answers)
	w = h.do("GET", "/api/ideas", nil, map[string]string{"Cookie": h.session()})
	if w.Code != http.StatusBadGateway || !strings.Contains(w.Body.String(), "the test refuses") {
		t.Errorf("failed: %d %s", w.Code, w.Body)
	}
}
