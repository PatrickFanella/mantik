package web

import (
	"encoding/json"
	"errors"
	"net/http"

	"git.subcult.tv/subculture-collective/mantik/internal/programme"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// Ideas is the answer of GET /api/ideas: the strategy ideas registered in
// this build, and the runs the service has recorded for them. The registries
// are checked into the binary, so the service does not publish them; the
// terminal app's Trading › Ideas reads the same two sources.
type Ideas struct {
	Programmes []IdeaProgramme        `json:"programmes"`
	Runs       []storage.ProgrammeRun `json:"runs"`
}

// IdeaProgramme is one registry, with each hypothesis cut down to what the
// pages show. Its fields are those of programme.Hypothesis.
type IdeaProgramme struct {
	Programme  string `json:"programme"`
	Hypotheses []Idea `json:"hypotheses"`
}

// Idea is one registered hypothesis.
type Idea struct {
	Name       string           `json:"name"`
	Registered string           `json:"registered"`
	Statement  string           `json:"statement"`
	Source     string           `json:"source"`
	Proposer   string           `json:"proposer"`
	Signal     string           `json:"signal"`
	Cadence    string           `json:"cadence"`
	Stocks     string           `json:"stocks"`
	Benchmark  string           `json:"benchmark"`
	TestWindow string           `json:"test_window"`
	Spent      *programme.Spent `json:"spent,omitempty"`
	ReplacedBy string           `json:"replaced_by,omitempty"`
	Hold       string           `json:"hold,omitempty"`
}

// NewIdeas cuts the registries down and pairs them with the recorded runs.
func NewIdeas(registries []programme.Registry, runs []storage.ProgrammeRun) Ideas {
	out := Ideas{Programmes: []IdeaProgramme{}, Runs: runs}
	if out.Runs == nil {
		out.Runs = []storage.ProgrammeRun{}
	}
	for _, r := range registries {
		p := IdeaProgramme{Programme: r.Programme, Hypotheses: []Idea{}}
		for _, h := range r.Hypotheses {
			p.Hypotheses = append(p.Hypotheses, Idea{Name: h.Name, Registered: h.Registered, Statement: h.Statement, Source: h.Citation.Text, Proposer: h.Proposer.Kind, Signal: h.Signal, Cadence: h.Cadence, Stocks: h.Universe.Rule, Benchmark: h.Benchmark, TestWindow: h.TestWindow, Spent: h.Spent, ReplacedBy: h.ReplacedBy, Hold: h.Hold})
		}
		out.Programmes = append(out.Programmes, p)
	}
	return out
}

// ideas serves GET /api/ideas.
func (s *Server) ideas() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeJSON(w, http.StatusMethodNotAllowed, "this route only reads", "method_not_allowed")
			return
		}
		var registries []programme.Registry
		for _, name := range programme.Programmes {
			registry, err := programme.LoadProgramme(name)
			if err != nil {
				s.cfg.Log.Warn("a strategy registry cannot be read", "programme", name, "error", err)
				writeJSON(w, http.StatusInternalServerError, "the strategy registries cannot be read", "internal")
				return
			}
			registries = append(registries, registry)
		}
		var records storage.TradingRecords
		if err := (serviceReader{s, s.cfg.Host}).Get(r.Context(), "/v1/trading-records", &records, 0); err != nil {
			var failure *serviceError
			switch {
			case errors.As(err, &failure) && failure.status == http.StatusNotFound:
				writeJSON(w, http.StatusNotFound, "", "not_offered")
			case errors.As(err, &failure) && failure.status == 0 && failure.err != nil:
				writeJSON(w, http.StatusBadGateway, failure.text, "service_unreachable")
			default:
				writeJSON(w, http.StatusBadGateway, err.Error(), "service_failed")
			}
			return
		}
		raw, err := json.Marshal(NewIdeas(registries, records.Runs))
		if err != nil {
			s.cfg.Log.Warn("the ideas cannot be encoded", "error", err)
			writeJSON(w, http.StatusInternalServerError, "the ideas cannot be written", "internal")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(append(raw, '\n'))
	})
}
