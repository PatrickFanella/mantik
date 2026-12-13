package web

import (
	"encoding/json"
	"net/http"
	"sync"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
)

// Watchlist is the answer of GET /api/watchlist: the stocks the reader
// watches, in the order the file keeps them.
type Watchlist struct {
	Symbols []string `json:"symbols"`
}

// WatchChange is the body of POST /api/watchlist.
type WatchChange struct {
	Symbol string `json:"symbol"`
}

// WatchResult is the answer of POST /api/watchlist: whether the stock is on
// the watchlist now.
type WatchResult struct {
	Symbol  string `json:"symbol"`
	Watched bool   `json:"watched"`
}

// watchlist serves the file the terminal app keeps its watchlist in, in
// Config.StateDir. GET lists it. POST watches a stock that is not on it and
// unwatches one that is, as the terminal app's w does, so a repeated request
// undoes the first.
func (s *Server) watchlist() http.Handler {
	var mu sync.Mutex // the file is read, changed and replaced as one step
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodPost:
		default:
			w.Header().Set("Allow", "GET, HEAD, POST")
			writeJSON(w, http.StatusMethodNotAllowed, "this route lists the watchlist and changes it with POST", "method_not_allowed")
			return
		}
		if s.cfg.StateDir == "" {
			writeJSON(w, http.StatusServiceUnavailable, "mantik web was started without a private state directory", "no_state_directory")
			return
		}
		var answer any
		var err error
		mu.Lock()
		if r.Method == http.MethodPost {
			var change WatchChange
			d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10))
			d.DisallowUnknownFields()
			if d.Decode(&change) != nil || !hostinfo.StockSymbol.MatchString(change.Symbol) {
				mu.Unlock()
				writeJSON(w, http.StatusBadRequest, "send one stock symbol, for example {\"symbol\":\"AAPL\"}", "bad_symbol")
				return
			}
			var added bool
			added, err = hostinfo.ToggleWatch(s.cfg.StateDir, change.Symbol)
			answer = WatchResult{Symbol: change.Symbol, Watched: added}
		} else {
			var list []string
			list, err = hostinfo.Watchlist(s.cfg.StateDir)
			if list == nil {
				list = []string{}
			}
			answer = Watchlist{Symbols: list}
		}
		mu.Unlock()
		if err != nil {
			s.cfg.Log.Warn("the watchlist cannot be used", "error", err)
			writeJSON(w, http.StatusInternalServerError, err.Error(), "unreadable")
			return
		}
		raw, err := json.Marshal(answer)
		if err != nil {
			s.cfg.Log.Warn("the watchlist cannot be encoded", "error", err)
			writeJSON(w, http.StatusInternalServerError, "the watchlist cannot be written", "internal")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(append(raw, '\n'))
	})
}
