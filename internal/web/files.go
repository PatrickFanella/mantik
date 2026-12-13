package web

import (
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/words"
)

// InvestigationRow is one line of GET /api/investigations: what the terminal
// app's Research › Investigations table shows of a saved note.
type InvestigationRow struct {
	// Name is the note's file name; GET /api/investigations/{name} opens it.
	Name   string    `json:"name"`
	At     time.Time `json:"at"`
	Symbol string    `json:"symbol"`
	// Stock is the company's name, when the note has one.
	Stock string `json:"stock,omitempty"`
	// Facts counts the numbered facts the note holds.
	Facts int `json:"facts"`
	// Found is the write-up's summary, or why there is none.
	Found string `json:"found"`
}

// BriefRow is one line of GET /api/briefs: what the terminal app's Research ›
// Daily briefs table shows of a saved brief.
type BriefRow struct {
	// Name is the brief's file name; GET /api/briefs/{name} opens it.
	Name   string `json:"name"`
	Date   string `json:"date"`
	BookID string `json:"book_id"`
	// Equity and Return are decimal strings as the brief holds them: Return is
	// the book's time-weighted return as a fraction, not a percent. Either is
	// empty when the brief has no number.
	Equity string `json:"equity"`
	Return string `json:"return"`
}

// Brief is GET /api/briefs/{name}: the brief and the day it is for. The
// request and the source it was made from stay in the file.
type Brief struct {
	Date  string             `json:"date"`
	Brief service.DailyBrief `json:"brief"`
}

// InvestigationRows lists saved notes the way the terminal app's table does.
func InvestigationRows(notes []hostinfo.NamedInvestigation) []InvestigationRow {
	rows := []InvestigationRow{}
	for _, n := range notes {
		found := "No write-up. " + n.WriteUpFailure
		if n.WriteUp != nil {
			found = n.WriteUp.Summary
		}
		rows = append(rows, InvestigationRow{Name: n.Name, At: n.At, Symbol: words.Plain(n.Symbol), Stock: words.Plain(n.Investigation.Name), Facts: len(n.Evidence), Found: words.Plain(found)})
	}
	return rows
}

// BriefRows lists saved briefs the way the terminal app's table does.
func BriefRows(briefs []hostinfo.NamedBrief) []BriefRow {
	rows := []BriefRow{}
	for _, b := range briefs {
		rows = append(rows, BriefRow{Name: b.Name, Date: words.Plain(b.Request.Date), BookID: words.Plain(b.Brief.BookID), Equity: b.Brief.Equity.Value, Return: b.Brief.BookTWR.Value})
	}
	return rows
}

// files registers the routes that read the private files in Config.StateDir:
// the saved investigations and daily briefs.
func (s *Server) files(mux *http.ServeMux) {
	investigations := func() string { return filepath.Join(s.cfg.StateDir, "investigations") }
	briefs := func() string { return filepath.Join(s.cfg.StateDir, "briefs") }
	mux.Handle("/api/investigations", s.signedIn(s.read(func(*http.Request) (any, error) {
		notes, err := hostinfo.ListInvestigations(investigations(), 200)
		return map[string]any{"investigations": InvestigationRows(notes)}, err
	})))
	mux.Handle("/api/investigations/{name}", s.signedIn(s.read(func(r *http.Request) (any, error) {
		return hostinfo.ReadInvestigation(investigations(), r.PathValue("name"))
	})))
	mux.Handle("/api/briefs", s.signedIn(s.read(func(*http.Request) (any, error) {
		list, err := hostinfo.ListBriefs(briefs())
		return map[string]any{"briefs": BriefRows(list)}, err
	})))
	mux.Handle("/api/briefs/{name}", s.signedIn(s.read(func(r *http.Request) (any, error) {
		receipt, err := hostinfo.ReadBrief(briefs(), r.PathValue("name"))
		return Brief{Date: receipt.Request.Date, Brief: receipt.Brief}, err
	})))
}

// read answers a GET or HEAD with what get returns as JSON. A name that is not
// one plain file name is 400, a file that is not there 404.
func (s *Server) read(get func(*http.Request) (any, error)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeJSON(w, http.StatusMethodNotAllowed, "this route only reads", "method_not_allowed")
			return
		}
		if s.cfg.StateDir == "" {
			writeJSON(w, http.StatusServiceUnavailable, "mantik web was started without a private state directory", "no_state_directory")
			return
		}
		v, err := get(r)
		switch {
		case errors.Is(err, hostinfo.ErrBadName):
			writeJSON(w, http.StatusBadRequest, "that is not the name of a file here", "bad_name")
			return
		case errors.Is(err, hostinfo.ErrNotFound):
			writeJSON(w, http.StatusNotFound, "there is no such file", "not_found")
			return
		case err != nil:
			s.cfg.Log.Warn("private files cannot be read", "path", r.URL.Path, "error", err)
			writeJSON(w, http.StatusInternalServerError, err.Error(), "unreadable")
			return
		}
		raw, err := json.Marshal(v)
		if err != nil {
			s.cfg.Log.Warn("private file cannot be encoded", "path", r.URL.Path, "error", err)
			writeJSON(w, http.StatusInternalServerError, "the file cannot be written", "internal")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(append(raw, '\n'))
	})
}
