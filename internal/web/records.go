package web

import (
	"encoding/json"
	"net/http"

	"git.subcult.tv/subculture-collective/mantik/internal/recordlists"
)

// recordLists serves GET /api/record-lists: the service's catalogues in the
// reader's words, from internal/recordlists, the list the terminal app's
// Records › All records shows. It does not read the service.
func (s *Server) recordLists() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeJSON(w, http.StatusMethodNotAllowed, "this route only reads", "method_not_allowed")
			return
		}
		raw, err := json.Marshal(struct {
			Lists []recordlists.List `json:"lists"`
		}{recordlists.All()})
		if err != nil {
			s.cfg.Log.Warn("record lists cannot be encoded", "error", err)
			writeJSON(w, http.StatusInternalServerError, "the lists cannot be written", "internal")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(append(raw, '\n'))
	})
}
