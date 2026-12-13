package web

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"git.subcult.tv/subculture-collective/mantik/internal/recordlists"
)

func TestWebRecordListsNeedASession(t *testing.T) {
	h := newHarness(t)
	for _, method := range []string{"GET", "HEAD"} {
		w := h.do(method, "/api/record-lists", nil, map[string]string{"Accept": "application/json"})
		var body map[string]string
		if w.Code != http.StatusUnauthorized || method == "GET" && (json.Unmarshal(w.Body.Bytes(), &body) != nil || body["code"] != "sign_in_required") {
			t.Errorf("%s: %d %s", method, w.Code, w.Body)
		}
	}
}

// The route serves the list the terminal app shows, in its order and words.
func TestWebRecordListsServeTheTerminalAppsList(t *testing.T) {
	h := newHarness(t)
	w := h.do("GET", "/api/record-lists", nil, map[string]string{"Cookie": h.session()})
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v %s", w.Code, w.Header(), w.Body)
	}
	var got struct {
		Lists []recordlists.List `json:"lists"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err, w.Body)
	}
	if !slices.Equal(got.Lists, recordlists.All()) || len(got.Lists) == 0 {
		t.Errorf("served %d lists, the terminal app has %d", len(got.Lists), len(recordlists.All()))
	}
	if head := h.do("HEAD", "/api/record-lists", nil, map[string]string{"Cookie": h.session()}); head.Code != http.StatusOK {
		t.Errorf("HEAD: %d", head.Code)
	}
}

func TestWebRecordListsReadOnly(t *testing.T) {
	h := newHarness(t)
	cookie := h.session()
	for _, method := range []string{"POST", "PUT", "PATCH", "DELETE", "OPTIONS"} {
		w := h.do(method, "/api/record-lists", strings.NewReader("{}"), map[string]string{"Cookie": cookie, "Sec-Fetch-Site": "same-origin"})
		var body map[string]string
		if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD" || json.Unmarshal(w.Body.Bytes(), &body) != nil || body["code"] != "method_not_allowed" {
			t.Errorf("%s: %d %v %s", method, w.Code, w.Header(), w.Body)
		}
	}
}
