package web

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/hostjob"
	"git.subcult.tv/subculture-collective/mantik/internal/loopbacktest"
)

// gatedMantik prints a line, then waits for the test to create a file before
// it prints the next, so a test can tell that each line was sent as it was
// written and not when the run ended.
func gatedMantik(dir string) string {
	wait := func(name string) string {
		return `while [ ! -e "` + filepath.Join(dir, name) + `" ]; do sleep 0.02; done; `
	}
	return "#!/bin/sh\necho first\n" + wait("one") + "echo second\n" + wait("two") + "printf 'thi'\n" + wait("three") + "echo rd\n"
}

type event struct {
	name string
	data map[string]any
}

// events reads server-sent events from a stream, one at a time.
type events struct {
	t   *testing.T
	sc  *bufio.Scanner
	got chan event
}

func readEvents(t *testing.T, body *bufio.Scanner) *events {
	e := &events{t: t, sc: body, got: make(chan event, 16)}
	go func() {
		defer close(e.got)
		var cur event
		for body.Scan() {
			line := body.Text()
			switch {
			case strings.HasPrefix(line, "event: "):
				cur.name = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				cur.data = nil
				_ = json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &cur.data)
			case line == "" && cur.name != "":
				e.got <- cur
				cur = event{}
			}
		}
	}()
	return e
}

// next waits for the next event, which must arrive within the time given.
func (e *events) next() event {
	e.t.Helper()
	select {
	case ev, ok := <-e.got:
		if !ok {
			e.t.Fatal("the stream ended")
		}
		return ev
	case <-time.After(5 * time.Second):
		e.t.Fatal("no event within 5 seconds")
	}
	return event{}
}

func strs(v any) []string {
	var out []string
	for _, x := range v.([]any) {
		out = append(out, x.(string))
	}
	return out
}

// waitForOutput waits until run j has printed exactly lines.
func waitForOutput(t *testing.T, j *hostjob.Job, want ...string) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if lines, _, _ := j.State(); slices.Equal(lines, want) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("the run did not print %q", want)
		}
	}
}

// streamServer serves the web app on a real listener.
func streamServer(t *testing.T, h *jobsHarness) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(loopbacktest.GoClientOnly(h.server))
	t.Cleanup(srv.Close)
	return srv
}

func openStream(t *testing.T, srv *httptest.Server, h *jobsHarness, id string) (*http.Response, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, "GET", srv.URL+"/api/jobs/"+id+"/events", nil)
	req.Header.Set("Cookie", h.cookie)
	req.Header.Set("Accept", "text/event-stream")
	res, err := (&http.Transport{DisableKeepAlives: true}).RoundTrip(req)
	if err != nil {
		cancel()
		t.Fatal(err)
	}
	t.Cleanup(func() { cancel(); res.Body.Close() })
	return res, cancel
}

func TestWebJobStreamSendsEachLineAsItIsWritten(t *testing.T) {
	h := newJobsHarness(t)
	gates := t.TempDir()
	writeScript(t, h.server.cfg.Binary, gatedMantik(gates))
	id := h.start(`{"kind":"mantik","command":"book"}`)["id"].(float64)
	j, _ := h.jobs.Job(int(id))
	waitForOutput(t, j, "first")
	srv := streamServer(t, h)
	res, _ := openStream(t, srv, h, formatID(id))
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/event-stream" || res.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v", res.StatusCode, res.Header)
	}
	if res.Header.Get("Content-Encoding") != "" {
		t.Errorf("the stream is compressed: %v", res.Header)
	}
	ev := readEvents(t, bufio.NewScanner(res.Body))

	open := func(name string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(gates, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// Each event is read before the run is let go on, so none can have waited
	// for the run to end.
	first := ev.next()
	if first.name != "output" || first.data["from"] != 0.0 || !slices.Equal(strs(first.data["lines"]), []string{"first"}) {
		t.Fatalf("%+v", first)
	}
	open("one")
	if second := ev.next(); second.name != "output" || second.data["from"] != 1.0 || !slices.Equal(strs(second.data["lines"]), []string{"second"}) {
		t.Fatalf("%+v", second)
	}
	open("two")
	// A line that is not finished is sent as it stands, and again when it is.
	if part := ev.next(); part.name != "output" || part.data["from"] != 2.0 || !slices.Equal(strs(part.data["lines"]), []string{"thi"}) {
		t.Fatalf("%+v", part)
	}
	open("three")
	if whole := ev.next(); whole.name != "output" || whole.data["from"] != 2.0 || !slices.Equal(strs(whole.data["lines"]), []string{"third"}) {
		t.Fatalf("%+v", whole)
	}
	end := ev.next()
	if end.name != "end" || end.data["state"] != "done" || end.data["id"] != id || end.data["ended"] == nil {
		t.Fatalf("%+v", end)
	}
	if _, open := <-ev.got; open {
		t.Error("the stream went on after the end")
	}
}

func TestWebJobStreamOfAnEndedRun(t *testing.T) {
	h := newJobsHarness(t)
	writeScript(t, h.server.cfg.Binary, "#!/bin/sh\necho 'mantik: no such book'\nexit 3\n")
	id := h.start(`{"kind":"mantik","command":"book"}`)["id"].(float64)
	h.wait(id)
	res, _ := openStream(t, streamServer(t, h), h, formatID(id))
	ev := readEvents(t, bufio.NewScanner(res.Body))
	if out := ev.next(); out.name != "output" || out.data["from"] != 0.0 || !slices.Equal(strs(out.data["lines"]), []string{"mantik: no such book"}) {
		t.Fatalf("%+v", out)
	}
	if end := ev.next(); end.name != "end" || end.data["state"] != "failed" || end.data["error"] != "exit status 3" {
		t.Fatalf("%+v", end)
	}
	// A run that printed nothing still gets its first event.
	writeScript(t, h.server.cfg.Binary, "#!/bin/sh\n")
	id = h.start(`{"kind":"mantik","command":"book"}`)["id"].(float64)
	h.wait(id)
	res, _ = openStream(t, streamServer(t, h), h, formatID(id))
	ev = readEvents(t, bufio.NewScanner(res.Body))
	if out := ev.next(); out.name != "output" || len(strs(out.data["lines"])) != 0 {
		t.Fatalf("%+v", out)
	}
	if end := ev.next(); end.name != "end" || end.data["state"] != "done" {
		t.Fatalf("%+v", end)
	}
}

// streamStacks counts the goroutines in a server's stream handler.
func streamStacks() int {
	buf := make([]byte, 1<<20)
	n := 0
	for _, g := range strings.Split(string(buf[:runtime.Stack(buf, true)]), "\n\n") {
		if strings.Contains(g, "(*Server).jobEvents") {
			n++
		}
	}
	return n
}

func TestWebJobStreamIsFreedWhenThePageCloses(t *testing.T) {
	h := newJobsHarness(t)
	// This run prints a line and then waits for a minute.
	writeScript(t, h.server.cfg.Binary, "#!/bin/sh\necho started\nexec sleep 60\n")
	id := h.start(`{"kind":"mantik","command":"book"}`)["id"].(float64)
	j, _ := h.jobs.Job(int(id))
	waitForOutput(t, j, "started")
	srv := streamServer(t, h)
	before := runtime.NumGoroutine()
	var cancels []context.CancelFunc
	for range 5 {
		res, cancel := openStream(t, srv, h, formatID(id))
		cancels = append(cancels, cancel)
		if ev := readEvents(t, bufio.NewScanner(res.Body)).next(); ev.name != "output" {
			t.Fatalf("%+v", ev)
		}
	}
	if n := streamStacks(); n != 5 {
		t.Fatalf("%d streams open, want 5", n)
	}
	// Each stream has sent its event and is waiting for the run to print
	// more. The page closes: the requests end, and nothing is left behind.
	time.Sleep(3 * streamGap)
	for _, cancel := range cancels {
		cancel()
	}
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if streamStacks() == 0 && runtime.NumGoroutine() <= before {
			break
		}
		if time.Now().After(deadline) {
			buf := make([]byte, 1<<20)
			t.Fatalf("%d stream goroutines left, %d goroutines against %d before:\n%s", streamStacks(), runtime.NumGoroutine(), before, buf[:runtime.Stack(buf, true)])
		}
	}
	if !j.Running() {
		t.Error("closing a stream ended the run")
	}
}

func TestWebJobStreamRefusals(t *testing.T) {
	h := newJobsHarness(t)
	id := h.start(`{"kind":"mantik","command":"version","arguments":"--wait"}`)["id"].(float64)
	target := "/api/jobs/" + formatID(id) + "/events"
	if w := h.do("GET", target, nil, map[string]string{"Accept": "text/event-stream"}); w.Code != http.StatusUnauthorized {
		t.Errorf("without a session: %d", w.Code)
	}
	if code, out := h.call("GET", "/api/jobs/99/events", ""); code != http.StatusNotFound || out["code"] != "unknown_job" {
		t.Errorf("unknown run: %d %v", code, out)
	}
	if code, out := h.call("GET", "/api/jobs/x/events", ""); code != http.StatusNotFound || out["code"] != "unknown_job" {
		t.Errorf("bad id: %d %v", code, out)
	}
	for _, method := range []string{"POST", "PUT", "DELETE", "HEAD"} {
		w := h.do(method, target, nil, map[string]string{"Cookie": h.cookie, "Sec-Fetch-Site": "same-origin"})
		if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET" {
			t.Errorf("%s: %d %v", method, w.Code, w.Header())
		}
	}
	// A POST from another site never reaches the route.
	if w := h.do("POST", target, nil, map[string]string{"Cookie": h.cookie, "Sec-Fetch-Site": "cross-site"}); w.Code != http.StatusForbidden {
		t.Errorf("another origin: %d", w.Code)
	}
	if j, _ := h.jobs.Job(int(id)); !j.Running() {
		t.Error("a refused request ended the run")
	}
}

// noFlush is a response writer that cannot be flushed.
type noFlush struct{ http.ResponseWriter }

func TestWebJobStreamNeedsAWriterThatFlushes(t *testing.T) {
	h := newJobsHarness(t)
	id := h.start(`{"kind":"mantik","command":"version","arguments":"--wait"}`)["id"].(float64)
	r := httptest.NewRequest("GET", "/api/jobs/"+formatID(id)+"/events", nil)
	r.Header.Set("Cookie", h.cookie)
	rec := httptest.NewRecorder()
	h.server.ServeHTTP(noFlush{rec}, r)
	var out map[string]string
	if rec.Code != http.StatusInternalServerError || json.Unmarshal(rec.Body.Bytes(), &out) != nil || out["code"] != "internal" || strings.Contains(rec.Header().Get("Content-Type"), "event-stream") {
		t.Errorf("%d %v %s", rec.Code, rec.Header(), rec.Body)
	}
}
