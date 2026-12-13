package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

// GET /api/jobs/{id}/events streams a run's output as server-sent events, so a
// page that follows a long run is sent each line once, as it is written,
// instead of reading the whole output again every second.
//
// The stream sends two kinds of event, each with a JSON object as its data:
//
//	event: output
//	data: {"from":2,"lines":["third line","a fourth that is still being w"]}
//
//	event: end
//	data: {...the run, as GET /api/jobs lists it...}
//
// An output event says: keep the first `from` lines you hold, then add
// `lines`. The first event has from 0 and every line the run has kept. After
// that, from is the first line that changed, which is the last one sent when
// that line was not finished (it had no line break yet) or a progress bar
// redrew it. The lines are the ones GET /api/jobs/{id} returns (hostjob.Follower
// makes both).
//
// A run keeps only its newest 256 KiB of output. When a reader falls so far
// behind that older lines were dropped before it was sent them, the next output
// event has from 0 and starts at the oldest line the run still has, so the
// reader replaces everything it holds. A reader that keeps up never sees this.
//
// The stream ends after an `end` event, which comes once the run has ended and
// its last output was sent. A run that has already ended gets its output and
// the end event at once. A `: keep-alive` comment goes out every 20 seconds so
// a proxy does not close a quiet stream.

const (
	// streamGap is the shortest time between two output events, so a run that
	// prints a line at a time is sent in batches. It is not a polling interval:
	// the stream waits for a write.
	streamGap = 100 * time.Millisecond
	// streamKeepAlive is how long a quiet stream goes without sending.
	streamKeepAlive = 20 * time.Second
	// streamWrite is how long one event may take to reach the browser. A reader
	// that stopped reading is let go instead of holding the stream open.
	streamWrite = 30 * time.Second
)

// jobEvents serves GET /api/jobs/{id}/events.
func (s *Server) jobEvents() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", "GET")
			writeJSON(w, http.StatusMethodNotAllowed, "a run's output is streamed with GET", "method_not_allowed")
			return
		}
		j, ok := s.jobID(w, r)
		if !ok {
			return
		}
		rc := http.NewResponseController(w)
		h := w.Header()
		h.Set("Content-Type", "text/event-stream")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Accel-Buffering", "no") // nginx-style proxies must not buffer it
		// Send the headers now, which also finds out whether the writer can
		// flush: a stream that cannot be flushed is no stream.
		if err := rc.Flush(); err != nil {
			h.Del("X-Accel-Buffering")
			s.cfg.Log.Warn("a run's output cannot be streamed", "error", err)
			writeJSON(w, http.StatusInternalServerError, "the output cannot be streamed here", "internal")
			return
		}
		send := func(event string, data any) bool {
			raw, err := json.Marshal(data)
			if err != nil {
				return false
			}
			_ = rc.SetWriteDeadline(time.Now().Add(streamWrite))
			if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, raw); err != nil {
				return false
			}
			return rc.Flush() == nil
		}
		keepAlive := time.NewTicker(streamKeepAlive)
		defer keepAlive.Stop()
		ctx := r.Context()
		f := j.Follow()
		for {
			step := f.Step()
			if step.Changed {
				u := step.Update
				if !send("output", map[string]any{"from": u.From, "lines": u.Lines}) {
					return
				}
				keepAlive.Reset(streamKeepAlive)
			}
			if !step.Ended.IsZero() {
				send("end", jobViewOf(j, step.Ended, step.Err))
				return
			}
			if step.Changed {
				// Let a burst of writes gather into the next event, then read
				// again: it may have changed again meanwhile.
				pause := time.NewTimer(streamGap)
				select {
				case <-ctx.Done():
					pause.Stop()
					return
				case <-pause.C:
				}
				continue
			}
			// Nothing new: wait for a write or the end. Nothing here holds the
			// run's lock; the Follower copied what it needed and let go.
		wait:
			for {
				select {
				case <-ctx.Done():
					return
				case <-step.Wait:
					break wait
				case <-keepAlive.C:
					_ = rc.SetWriteDeadline(time.Now().Add(streamWrite))
					if _, err := fmt.Fprint(w, ": keep-alive\n\n"); err != nil || rc.Flush() != nil {
						return
					}
				}
			}
		}
	})
}
