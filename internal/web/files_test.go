package web

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
)

// newFilesHarness is a web server whose private state directory is dir, a
// temporary one in every test: the tests never read the real one.
func newFilesHarness(t *testing.T, dir string) *harness {
	t.Helper()
	h := newHarness(t)
	u, _ := url.Parse(h.service.URL)
	var err error
	h.server, err = New(Config{Service: u, Token: testToken, Secret: h.secret, Host: fakeHost{}, StateDir: dir, App: fstest.MapFS{}, Log: slog.New(slog.NewTextHandler(&h.log, nil)), Now: func() time.Time { return h.now }})
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func saveNote(t *testing.T, state, symbol string, at time.Time, write func(*hostinfo.Investigation)) string {
	t.Helper()
	v := hostinfo.Investigation{Schema: hostinfo.InvestigationSchema, Symbol: symbol, At: at, Evidence: []hostinfo.Evidence{{ID: "P1", Kind: "price", Source: "alpaca", Text: "Closed at 1."}}}
	if write != nil {
		write(&v)
	}
	path, err := hostinfo.SaveInvestigation(filepath.Join(state, "investigations"), v)
	if err != nil {
		t.Fatal(err)
	}
	return filepath.Base(path)
}

func saveBrief(t *testing.T, state, name, date string) {
	t.Helper()
	dir := filepath.Join(state, "briefs")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(hostinfo.BriefReceipt{
		Request: hostinfo.BriefRequest{Date: date, ServiceURL: "http://service.example"},
		Source:  service.BriefSource{AsOf: time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)},
		Brief:   service.DailyBrief{BookID: "evidence25-book-2", Equity: service.BriefValue{Value: "1000.5"}, BookTWR: service.BriefValue{Value: "0.01"}},
		SHA256:  "abc",
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func get(h *harness, cookie, target string) (int, map[string]any, string) {
	h.t.Helper()
	w := h.do("GET", target, nil, map[string]string{"Cookie": cookie})
	var body map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &body)
	return w.Code, body, w.Body.String()
}

var fileRoutes = []string{"/api/investigations", "/api/investigations/20261212T154400Z-NVDA.json", "/api/briefs", "/api/briefs/a.json"}

func TestWebFileRoutesNeedASession(t *testing.T) {
	state := t.TempDir()
	saveNote(t, state, "NVDA", time.Now(), nil)
	h := newFilesHarness(t, state)
	for _, route := range fileRoutes {
		for _, method := range []string{"GET", "HEAD", "POST"} {
			w := h.do(method, route, nil, map[string]string{"Accept": "text/html", "Sec-Fetch-Site": "same-origin"})
			if w.Code != http.StatusUnauthorized || method != "HEAD" && !strings.Contains(w.Body.String(), `"sign_in_required"`) || strings.Contains(w.Body.String(), "NVDA") {
				t.Errorf("%s %s: %d %s", method, route, w.Code, w.Body)
			}
		}
	}
}

func TestWebFileRoutesReadOnly(t *testing.T) {
	h := newFilesHarness(t, t.TempDir())
	cookie := h.session()
	for _, route := range fileRoutes {
		for _, method := range []string{"POST", "PUT", "PATCH", "DELETE", "OPTIONS"} {
			w := h.do(method, route, strings.NewReader("{}"), map[string]string{"Cookie": cookie, "Sec-Fetch-Site": "same-origin"})
			if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD" || !strings.Contains(w.Body.String(), `"method_not_allowed"`) {
				t.Errorf("%s %s: %d %v %s", method, route, w.Code, w.Header(), w.Body)
			}
		}
	}
}

func TestWebInvestigationsList(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()

	// Nothing saved yet: an empty list, not null.
	if code, _, raw := get(h, cookie, "/api/investigations"); code != http.StatusOK || strings.TrimSpace(raw) != `{"investigations":[]}` {
		t.Errorf("no directory: %d %s", code, raw)
	}

	at := time.Date(2026, 12, 12, 15, 44, 0, 0, time.UTC)
	saveNote(t, state, "NVDA", at, func(v *hostinfo.Investigation) {
		v.Name = "NVIDIA Corp"
		v.WriteUp = &hostinfo.WriteUp{Provider: "claude", Summary: "A weak\nweek."}
	})
	saveNote(t, state, "AMD", at.Add(-time.Hour), func(v *hostinfo.Investigation) { v.WriteUpFailure = "not signed in" })
	if err := os.WriteFile(filepath.Join(state, "investigations", "notes.txt"), []byte("not a note"), 0o600); err != nil {
		t.Fatal(err)
	}

	w := h.do("GET", "/api/investigations", nil, map[string]string{"Cookie": cookie})
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v %s", w.Code, w.Header(), w.Body)
	}
	var got struct{ Investigations []InvestigationRow }
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := []InvestigationRow{
		{Name: "20261212T154400Z-NVDA.json", At: at, Symbol: "NVDA", Stock: "NVIDIA Corp", Facts: 1, Found: "A weak week."},
		{Name: "20261212T144400Z-AMD.json", At: at.Add(-time.Hour), Symbol: "AMD", Facts: 1, Found: "No write-up. not signed in"},
	}
	if fmt.Sprint(got.Investigations) != fmt.Sprint(want) {
		t.Errorf("newest first, as the terminal app lists them:\n got %+v\nwant %+v", got.Investigations, want)
	}
	if head := h.do("HEAD", "/api/investigations", nil, map[string]string{"Cookie": cookie}); head.Code != http.StatusOK {
		t.Errorf("HEAD: %d", head.Code)
	}
}

func TestWebInvestigationsListsTheNewest200(t *testing.T) {
	state := t.TempDir()
	dir := filepath.Join(state, "investigations")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := range 205 {
		saveNote(t, state, "AAA", start.Add(time.Duration(i)*time.Minute), nil)
	}
	h := newFilesHarness(t, state)
	_, body, _ := get(h, h.session(), "/api/investigations")
	list, _ := body["investigations"].([]any)
	if len(list) != 200 {
		t.Fatalf("%d notes", len(list))
	}
	first, last := list[0].(map[string]any), list[199].(map[string]any)
	if first["name"] != "20260101T032400Z-AAA.json" || last["name"] != "20260101T000500Z-AAA.json" {
		t.Errorf("the newest 200: %v to %v", first["name"], last["name"])
	}
}

func TestWebInvestigationByName(t *testing.T) {
	state := t.TempDir()
	at := time.Date(2026, 12, 12, 15, 44, 0, 0, time.UTC)
	name := saveNote(t, state, "NVDA", at, func(v *hostinfo.Investigation) {
		v.Question = "Is it cheap?"
		v.WriteUp = &hostinfo.WriteUp{Provider: "claude", Summary: "Maybe.", Findings: []hostinfo.Finding{{Text: "Fell.", Evidence: []string{"P1"}}}}
	})
	h := newFilesHarness(t, state)
	cookie := h.session()
	w := h.do("GET", "/api/investigations/"+name, nil, map[string]string{"Cookie": cookie})
	var got hostinfo.Investigation
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &got) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if got.Symbol != "NVDA" || got.Question != "Is it cheap?" || got.WriteUp == nil || got.WriteUp.Summary != "Maybe." || len(got.Evidence) != 1 || !got.At.Equal(at) {
		t.Errorf("the whole note: %s", w.Body)
	}
	if code, body, _ := get(h, cookie, "/api/investigations/20261212T154400Z-NONE.json"); code != http.StatusNotFound || body["code"] != "not_found" {
		t.Errorf("a note that is not there: %d %v", code, body)
	}
}

func TestWebBriefs(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()
	if code, _, raw := get(h, cookie, "/api/briefs"); code != http.StatusOK || strings.TrimSpace(raw) != `{"briefs":[]}` {
		t.Errorf("no directory: %d %s", code, raw)
	}
	saveBrief(t, state, "old.json", "2026-12-10")
	saveBrief(t, state, "new.json", "2026-12-12")
	if err := os.WriteFile(filepath.Join(state, "briefs", "other.json"), []byte(`{"x":1}`), 0o600); err != nil {
		t.Fatal(err)
	}

	w := h.do("GET", "/api/briefs", nil, map[string]string{"Cookie": cookie})
	var list struct{ Briefs []BriefRow }
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &list) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	want := []BriefRow{{Name: "new.json", Date: "2026-12-12", BookID: "evidence25-book-2", Equity: "1000.5", Return: "0.01"}, {Name: "old.json", Date: "2026-12-10", BookID: "evidence25-book-2", Equity: "1000.5", Return: "0.01"}}
	if fmt.Sprint(list.Briefs) != fmt.Sprint(want) {
		t.Errorf("newest day first:\n got %+v\nwant %+v", list.Briefs, want)
	}

	w = h.do("GET", "/api/briefs/new.json", nil, map[string]string{"Cookie": cookie})
	var one Brief
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &one) != nil || one.Date != "2026-12-12" || one.Brief.BookID != "evidence25-book-2" || one.Brief.Equity.Value != "1000.5" {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if strings.Contains(w.Body.String(), "service.example") || strings.Contains(w.Body.String(), "abc") {
		t.Errorf("the request and source stay in the file: %s", w.Body)
	}
	if code, body, _ := get(h, cookie, "/api/briefs/other.json"); code != http.StatusNotFound || body["code"] != "not_found" {
		t.Errorf("a file that is no brief: %d %v", code, body)
	}
	if code, _, _ := get(h, cookie, "/api/briefs/missing.json"); code != http.StatusNotFound {
		t.Errorf("a brief that is not there: %d", code)
	}
}

// A name that leaves its directory is refused, and so is a link that leads out
// of it. What is outside holds a marker that must never reach the browser.
func TestWebFileNamesStayInTheirDirectory(t *testing.T) {
	root := t.TempDir()
	state := filepath.Join(root, "state")
	name := saveNote(t, state, "NVDA", time.Now(), nil)
	saveBrief(t, state, "inside.json", "2026-12-12")
	outside := filepath.Join(root, "outside")
	if err := os.Mkdir(outside, 0o700); err != nil {
		t.Fatal(err)
	}
	secretNote := `{"schema":"` + hostinfo.InvestigationSchema + `","symbol":"SECRET","at":"2026-12-12T00:00:00Z","evidence":[]}`
	secretBrief := `{"Request":{"Date":"2026-12-13"},"Brief":{"BookID":"SECRET"}}`
	if os.WriteFile(filepath.Join(outside, "20261212T000000Z-SECRET.json"), []byte(secretNote), 0o600) != nil || os.WriteFile(filepath.Join(outside, "secret.json"), []byte(secretBrief), 0o600) != nil {
		t.Fatal("cannot write the files outside")
	}
	if os.WriteFile(filepath.Join(state, "secret.json"), []byte(secretBrief), 0o600) != nil || os.WriteFile(filepath.Join(state, "20261212T000000Z-SECRET.json"), []byte(secretNote), 0o600) != nil {
		t.Fatal("cannot write the files beside the directories")
	}
	for link, target := range map[string]string{
		"investigations/20261212T000000Z-LINK.json": filepath.Join(outside, "20261212T000000Z-SECRET.json"),
		"investigations/20261212T000001Z-REL.json":  "../20261212T000000Z-SECRET.json",
		"briefs/link.json":                          filepath.Join(outside, "secret.json"),
		"briefs/rel.json":                           "../secret.json",
	} {
		if err := os.Symlink(target, filepath.Join(state, link)); err != nil {
			t.Fatal(err)
		}
	}
	h := newFilesHarness(t, state)
	cookie := h.session()

	for _, c := range []struct {
		route, name string
		status      int
		code        string
	}{
		{"investigations", "%2E%2E", 400, "bad_name"},
		{"investigations", "..%2F20261212T000000Z-SECRET.json", 400, "bad_name"},
		{"investigations", "..%2Fbriefs%2Finside.json", 400, "bad_name"},
		{"investigations", "%2Fetc%2Fpasswd", 400, "bad_name"},
		{"investigations", url.PathEscape(filepath.Join(outside, "20261212T000000Z-SECRET.json")), 400, "bad_name"},
		{"investigations", "%5C..%5C20261212T000000Z-SECRET.json", 400, "bad_name"},
		{"investigations", "%00", 400, "bad_name"},
		{"investigations", "20261212T000000Z-LINK.json", 404, "not_found"},
		{"investigations", "20261212T000001Z-REL.json", 404, "not_found"},
		{"investigations", "notes.txt", 400, "bad_name"},
		{"briefs", "%2E%2E", 400, "bad_name"},
		{"briefs", "..%2Fsecret.json", 400, "bad_name"},
		{"briefs", "..%2Finvestigations%2F" + name, 400, "bad_name"},
		{"briefs", "%2Fetc%2Fpasswd", 400, "bad_name"},
		{"briefs", url.PathEscape(filepath.Join(outside, "secret.json")), 400, "bad_name"},
		{"briefs", "%5C..%5Csecret.json", 400, "bad_name"},
		{"briefs", "%00", 400, "bad_name"},
		{"briefs", "link.json", 404, "not_found"},
		{"briefs", "rel.json", 404, "not_found"},
	} {
		code, body, raw := get(h, cookie, "/api/"+c.route+"/"+c.name)
		if code != c.status || body["code"] != c.code || strings.Contains(raw, "SECRET") || strings.Contains(raw, "root:") {
			t.Errorf("%s/%s: %d %s", c.route, c.name, code, raw)
		}
	}

	// A literal ".." never reaches the handlers: the mux redirects to the
	// cleaned path. An empty name is no route at all; a link is not listed.
	if w := h.do("GET", "/api/briefs/../secret.json", nil, map[string]string{"Cookie": cookie}); w.Code/100 != 3 || strings.Contains(w.Body.String(), "SECRET") {
		t.Errorf("a literal ..: %d %s", w.Code, w.Body)
	}
	for _, route := range []string{"investigations", "briefs"} {
		if code, body, _ := get(h, cookie, "/api/"+route+"/"); code != http.StatusNotFound || body["code"] != "not_found" {
			t.Errorf("/api/%s/ with no name: %d %v", route, code, body)
		}
		if _, _, raw := get(h, cookie, "/api/"+route); strings.Contains(raw, "SECRET") || strings.Contains(raw, "LINK") || strings.Contains(raw, "link.json") {
			t.Errorf("/api/%s lists a link: %s", route, raw)
		}
	}
	// The files inside still open.
	if code, _, _ := get(h, cookie, "/api/investigations/"+name); code != http.StatusOK {
		t.Errorf("a note inside: %d", code)
	}
	if code, _, _ := get(h, cookie, "/api/briefs/inside.json"); code != http.StatusOK {
		t.Errorf("a brief inside: %d", code)
	}
}

func TestWebFileRoutesNeedAStateDirectory(t *testing.T) {
	h := newFilesHarness(t, "")
	cookie := h.session()
	for _, route := range fileRoutes {
		if code, body, _ := get(h, cookie, route); code != http.StatusServiceUnavailable || body["code"] != "no_state_directory" {
			t.Errorf("%s: %d %v", route, code, body)
		}
	}
}
