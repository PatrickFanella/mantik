package web

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"slices"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
)

// ServiceLog is what GET /api/services/log answers: the newest log lines of
// one of Mantik's background services, newest first.
type ServiceLog struct {
	Unit  string   `json:"unit"`
	Lines []string `json:"lines"`
}

// containerName is what Docker accepts as a container name. A name that fails
// it is refused before any command runs, so it can never be read as an option.
var containerName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$`)

// ServiceRow is one unit as GET /api/services lists it: the unit, and for a
// systemd unit what the terminal app warns before each change, by verb
// (hostinfo.Unit.Warning). A container has no warnings, because scripts/
// install.sh or docker compose changes it.
type ServiceRow struct {
	hostinfo.Unit
	Warnings map[string]string `json:"warnings,omitempty"`
}

// services serves GET /api/services: the units the terminal app's System ›
// Services lists, with their state and since when. They are Mantik's systemd
// user units and the containers of Mantik's compose project, as
// hostinfo.Services reads them. It starts, stops and restarts nothing.
func (s *Server) services() http.Handler {
	return readOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		units, err := s.cfg.Host.Units(r.Context())
		if err != nil {
			s.cfg.Log.Warn("services cannot be listed", "error", err)
			writeJSON(w, http.StatusBadGateway, err.Error(), "host_unreadable")
			return
		}
		rows := make([]ServiceRow, len(units))
		for i, u := range units {
			rows[i].Unit = u
			if !u.Docker {
				rows[i].Warnings = map[string]string{}
				for _, verb := range hostinfo.Verbs {
					rows[i].Warnings[verb] = u.Warning(verb)
				}
			}
		}
		writeData(w, s, rows)
	}))
}

// serviceLog serves GET /api/services/log?unit=<name>: the newest 200 log
// lines of one listed unit. A name that is not one of the listed units is
// refused before the log is read, and a name that could not be a Mantik unit
// or container before any command runs.
func (s *Server) serviceLog() http.Handler {
	return readOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := r.URL.Query().Get("unit")
		if !hostinfo.IsMantikUnit(name) && !containerName.MatchString(name) {
			writeJSON(w, http.StatusNotFound, "that is not one of Mantik's services", "unknown_unit")
			return
		}
		u, ok, err := s.listedUnit(r.Context(), name)
		switch {
		case err != nil:
			s.cfg.Log.Warn("services cannot be listed", "error", err)
			writeJSON(w, http.StatusBadGateway, err.Error(), "host_unreadable")
			return
		case !ok:
			writeJSON(w, http.StatusNotFound, "that is not one of Mantik's services", "unknown_unit")
			return
		}
		lines, err := s.cfg.Host.Log(r.Context(), u)
		if err != nil {
			s.cfg.Log.Warn("a service's log cannot be read", "unit", name, "error", err)
			writeJSON(w, http.StatusBadGateway, err.Error(), "host_unreadable")
			return
		}
		if lines == nil {
			lines = []string{}
		}
		writeData(w, s, ServiceLog{Unit: u.Unit, Lines: lines})
	}))
}

// listedUnit finds name among Mantik's units. Only a listed unit's log is read.
func (s *Server) listedUnit(ctx context.Context, name string) (hostinfo.Unit, bool, error) {
	units, err := s.cfg.Host.Units(ctx)
	if err != nil {
		return hostinfo.Unit{}, false, err
	}
	i := slices.IndexFunc(units, func(u hostinfo.Unit) bool { return u.Unit == name })
	if i < 0 {
		return hostinfo.Unit{}, false, nil
	}
	return units[i], true, nil
}

// readOnly answers GET and HEAD and refuses everything else.
func readOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeJSON(w, http.StatusMethodNotAllowed, "this route only reads", "method_not_allowed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// writeData answers 200 with v as JSON.
func writeData(w http.ResponseWriter, s *Server, v any) {
	raw, err := json.Marshal(v)
	if err != nil {
		s.cfg.Log.Warn("an answer cannot be encoded", "error", err)
		writeJSON(w, http.StatusInternalServerError, "the answer cannot be written", "internal")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(append(raw, '\n'))
}
