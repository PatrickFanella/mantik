package web

import (
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
)

var sameOrigin = map[string]string{"Sec-Fetch-Site": "same-origin"}

func watchHeaders(cookie string) map[string]string {
	return map[string]string{"Cookie": cookie, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json"}
}

func TestWebWatchlistNeedsASession(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	for _, method := range []string{"GET", "POST"} {
		w := h.do(method, "/api/watchlist", strings.NewReader(`{"symbol":"AAPL"}`), sameOrigin)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("%s without a session: %d", method, w.Code)
		}
	}
	if _, err := os.Stat(filepath.Join(state, "watchlist.json")); err == nil {
		t.Error("a request without a session wrote the watchlist")
	}
}

func TestWebWatchlistListsTheFileTheTerminalAppKeeps(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()
	if code, body, raw := get(h, cookie, "/api/watchlist"); code != http.StatusOK || raw != "{\"symbols\":[]}\n" {
		t.Fatalf("empty: %d %v %q", code, body, raw)
	}
	for _, symbol := range []string{"NVDA", "AAPL"} {
		if _, err := hostinfo.ToggleWatch(state, symbol); err != nil {
			t.Fatal(err)
		}
	}
	if code, _, raw := get(h, cookie, "/api/watchlist"); code != http.StatusOK || raw != "{\"symbols\":[\"AAPL\",\"NVDA\"]}\n" {
		t.Fatalf("after the terminal app's changes: %d %q", code, raw)
	}
}

func TestWebWatchlistPostWatchesAndUnwatches(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()
	post := func(body string) (int, string) {
		w := h.do("POST", "/api/watchlist", strings.NewReader(body), watchHeaders(cookie))
		return w.Code, w.Body.String()
	}
	if code, raw := post(`{"symbol":"AAPL"}`); code != http.StatusOK || raw != "{\"symbol\":\"AAPL\",\"watched\":true}\n" {
		t.Fatalf("watch: %d %q", code, raw)
	}
	// The terminal app reads the same file.
	if list, err := hostinfo.Watchlist(state); err != nil || len(list) != 1 || list[0] != "AAPL" {
		t.Fatalf("the terminal app reads %v, %v", list, err)
	}
	info, err := os.Stat(filepath.Join(state, "watchlist.json"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("the file's mode: %v, %v", info, err)
	}
	if _, err := os.Stat(filepath.Join(state, "watchlist.json.new")); err == nil {
		t.Fatal("the temporary file was left behind")
	}
	if code, raw := post(`{"symbol":"AAPL"}`); code != http.StatusOK || raw != "{\"symbol\":\"AAPL\",\"watched\":false}\n" {
		t.Fatalf("unwatch: %d %q", code, raw)
	}
	if list, _ := hostinfo.Watchlist(state); len(list) != 0 {
		t.Fatalf("the watchlist still holds %v", list)
	}
	// A change by the terminal app shows on the next GET.
	if _, err := hostinfo.ToggleWatch(state, "MSFT"); err != nil {
		t.Fatal(err)
	}
	if _, _, raw := get(h, cookie, "/api/watchlist"); raw != "{\"symbols\":[\"MSFT\"]}\n" {
		t.Fatalf("after the terminal app's change: %q", raw)
	}
}

func TestWebWatchlistChecksTheSymbol(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()
	for _, body := range []string{"", "{}", `{"symbol":""}`, `{"symbol":"aapl"}`, `{"symbol":"$AAPL"}`, `{"symbol":"../x"}`, `{"symbol":"AAPL,MSFT"}`, `{"symbol":"A12345678901234567"}`, `{"symbol":"AAPL","extra":1}`, `{"symbol":7}`, `["AAPL"]`, "not json"} {
		w := h.do("POST", "/api/watchlist", strings.NewReader(body), watchHeaders(cookie))
		if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "bad_symbol") {
			t.Errorf("%q: %d %s", body, w.Code, w.Body)
		}
	}
	if _, err := os.Stat(filepath.Join(state, "watchlist.json")); err == nil {
		t.Error("a refused symbol created the file")
	}
}

func TestWebWatchlistRefusesCrossOriginPosts(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()
	for name, headers := range map[string]map[string]string{
		"cross-site fetch": {"Sec-Fetch-Site": "cross-site"},
		"same-site fetch":  {"Sec-Fetch-Site": "same-site"},
		"foreign origin":   {"Origin": "https://evil.example"},
	} {
		headers["Cookie"] = cookie
		if w := h.do("POST", "/api/watchlist", strings.NewReader(`{"symbol":"AAPL"}`), headers); w.Code != http.StatusForbidden {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if list, _ := hostinfo.Watchlist(state); len(list) != 0 {
		t.Errorf("a cross-origin request changed the watchlist: %v", list)
	}
}

func TestWebWatchlistOtherMethods(t *testing.T) {
	h := newFilesHarness(t, t.TempDir())
	cookie := h.session()
	for _, method := range []string{"PUT", "DELETE", "PATCH"} {
		w := h.do(method, "/api/watchlist", strings.NewReader(`{"symbol":"AAPL"}`), watchHeaders(cookie))
		if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD, POST" {
			t.Errorf("%s: %d %q", method, w.Code, w.Header().Get("Allow"))
		}
	}
}

func TestWebWatchlistNeedsAStateDirectory(t *testing.T) {
	h := newFilesHarness(t, "")
	cookie := h.session()
	if code, body, _ := get(h, cookie, "/api/watchlist"); code != http.StatusServiceUnavailable || body["code"] != "no_state_directory" {
		t.Errorf("GET: %d %v", code, body)
	}
	if w := h.do("POST", "/api/watchlist", strings.NewReader(`{"symbol":"AAPL"}`), watchHeaders(cookie)); w.Code != http.StatusServiceUnavailable {
		t.Errorf("POST: %d", w.Code)
	}
}

func TestWebWatchlistLeavesAnUnreadableFileAlone(t *testing.T) {
	state := t.TempDir()
	path := filepath.Join(state, "watchlist.json")
	if err := os.WriteFile(path, []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	h := newFilesHarness(t, state)
	cookie := h.session()
	if code, body, _ := get(h, cookie, "/api/watchlist"); code != http.StatusInternalServerError || body["code"] != "unreadable" {
		t.Errorf("GET: %d %v", code, body)
	}
	if w := h.do("POST", "/api/watchlist", strings.NewReader(`{"symbol":"AAPL"}`), watchHeaders(cookie)); w.Code != http.StatusInternalServerError {
		t.Errorf("POST: %d", w.Code)
	}
	if raw, _ := os.ReadFile(path); string(raw) != "not json" {
		t.Errorf("the file was overwritten: %q", raw)
	}
}

func TestWebWatchlistKeepsEveryConcurrentChange(t *testing.T) {
	state := t.TempDir()
	h := newFilesHarness(t, state)
	cookie := h.session()
	symbols := []string{"AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG", "HHH", "III", "JJJ"}
	var wg sync.WaitGroup
	for _, symbol := range symbols {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if w := h.do("POST", "/api/watchlist", strings.NewReader(`{"symbol":"`+symbol+`"}`), watchHeaders(cookie)); w.Code != http.StatusOK {
				t.Errorf("%s: %d", symbol, w.Code)
			}
		}()
	}
	wg.Wait()
	if list, err := hostinfo.Watchlist(state); err != nil || !slices.Equal(list, symbols) {
		t.Fatalf("the watchlist holds %v, %v", list, err)
	}
}
