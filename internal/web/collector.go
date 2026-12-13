package web

import (
	"net/http"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/forward"
	"git.subcult.tv/subculture-collective/mantik/internal/overview"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
	"git.subcult.tv/subculture-collective/mantik/internal/words"
)

// CollectorSetup is what a HostReader may add to say whether a collector is
// set up on this machine. overview.Host does.
type CollectorSetup interface {
	// CollectorSetup returns the collector's settings file and whether it
	// names a collector here.
	CollectorSetup() (file string, configured bool)
}

// Collector is the answer of GET /api/collector: the runs the terminal app's
// Trading › Collector lists, newest first.
type Collector struct {
	// Configured says whether a settings file names a collector on this
	// machine; SettingsFile is where it is kept.
	Configured   bool           `json:"configured"`
	SettingsFile string         `json:"settings_file"`
	Runs         []CollectorRun `json:"runs"`
}

// CollectorRun is one collector run with what came of it.
type CollectorRun struct {
	// Number counts runs from the oldest, which is 1. It names the row.
	Number int       `json:"number"`
	At     time.Time `json:"at"`
	// State and Why say what came of the run, as overview.CycleState does;
	// Tone is good, warn, bad or dim.
	State string `json:"state"`
	Why   string `json:"why"`
	Tone  string `json:"tone"`
	// Window is the declaration the run collected for.
	Window string `json:"window"`
	// Record is the whole journal entry.
	Record service.QualCycleRecord `json:"record"`
}

// NewCollector says what came of each run, newest first as cycles are, with
// the windows that tell an early run from a missed one.
func NewCollector(cycles []service.QualCycleRecord, windows []forward.Record, file string, configured bool) Collector {
	out := Collector{Configured: configured, SettingsFile: file, Runs: []CollectorRun{}}
	for i, c := range cycles {
		state, why, tone := overview.CycleState(c, windows)
		out.Runs = append(out.Runs, CollectorRun{Number: len(cycles) - i, At: c.At, State: words.Plain(state), Why: words.Plain(why), Tone: string(tone), Window: words.Plain(c.DeclarationID), Record: c})
	}
	return out
}

// collector serves GET /api/collector: the collector's journal, with the
// windows from /v1/trading-records, which say whether a run that found
// nothing came too early.
func (s *Server) collector() http.Handler {
	return readOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cycles, err := s.cfg.Host.Cycles()
		if err != nil {
			s.cfg.Log.Warn("the collector's journal cannot be read", "error", err)
			writeJSON(w, http.StatusBadGateway, err.Error(), "host_unreadable")
			return
		}
		var records storage.TradingRecords
		if err := (serviceReader{s, s.cfg.Host}).Get(r.Context(), "/v1/trading-records", &records, overview.Slower); err != nil {
			writeJSON(w, http.StatusBadGateway, err.Error(), "service_failed")
			return
		}
		var file string
		configured := len(cycles) > 0
		if h, ok := s.cfg.Host.(CollectorSetup); ok {
			file, configured = h.CollectorSetup()
		}
		writeData(w, s, NewCollector(cycles, records.Windows, file, configured))
	}))
}
