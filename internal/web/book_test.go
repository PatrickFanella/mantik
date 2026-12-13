package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
	"git.subcult.tv/subculture-collective/mantik/internal/allocation"
	"git.subcult.tv/subculture-collective/mantik/internal/loopbacktest"
)

// fakeBookMantik stands in for mantik book: it says what it ran and whether
// it got the service token in its environment, without printing the token.
const fakeBookMantik = `#!/bin/sh
echo "ran $*"
if [ "$MANTIK_API_TOKEN" = "` + testToken + `" ]; then echo "has the service token"; fi
`

// bookService is a fake service with one paper book, book-1, whose view a
// test can change. It answers only the service token.
type bookService struct {
	*httptest.Server
	mu   sync.Mutex
	view account.OwnerBookView
}

func (b *bookService) change(f func(*account.OwnerBookView)) {
	b.mu.Lock()
	defer b.mu.Unlock()
	f(&b.view)
}

func testBook() account.OwnerBookView {
	sleeve := func(id string, paused, retired bool) account.OwnerSleeveView {
		return account.OwnerSleeveView{Sleeve: allocation.Sleeve{ID: "sleeve-" + id, StrategyID: id}, Paused: paused, Retired: retired}
	}
	return account.OwnerBookView{
		Config:  account.CappedConfig{ID: "book-1", BrokerAccountID: "paper-1", Type: account.Cash, OpenedAt: time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC), OpeningCash: "2000", DepositAmount: "500", EveryWeeks: 2, FundingMode: account.OwnerReceipts},
		Version: 7,
		Sleeves: []account.OwnerSleeveView{sleeve("spy-hold", false, false), sleeve("dip-buy", true, false), sleeve("old", true, true)},
	}
}

// newBookHarness serves the job routes against a bookService.
func newBookHarness(t *testing.T) (*jobsHarness, *bookService) {
	t.Helper()
	h := newJobsHarness(t)
	svc := &bookService{view: testBook()}
	svc.Server = httptest.NewServer(loopbacktest.GoClientOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+testToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Method != http.MethodGet || r.URL.Path != "/v1/capped-books/book-1/owner-view" {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"error":"no such book"}`))
			return
		}
		svc.mu.Lock()
		defer svc.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(svc.view)
	})))
	t.Cleanup(svc.Close)
	cfg := h.server.cfg
	cfg.Service, _ = url.Parse(svc.URL)
	cfg.Binary = filepath.Join(t.TempDir(), "mantik")
	writeScript(t, cfg.Binary, fakeBookMantik)
	var err error
	if h.server, err = New(cfg); err != nil {
		t.Fatal(err)
	}
	return h, svc
}

func TestWebBookActionsSayWhatEachKeyCanDo(t *testing.T) {
	h, svc := newBookHarness(t)
	code, out := h.call("GET", "/api/book-actions?book=book-1", "")
	if code != http.StatusOK || out["book"] != "book-1" || out["version"] != float64(7) {
		t.Fatalf("%d %v", code, out)
	}
	actions := out["actions"].(map[string]any)
	want := map[string]map[string]any{
		"pause_strategy":   {"title": "Pause a strategy", "intro": "A paused strategy opens no new position. You can resume it.", "strategies": []any{"spy-hold"}},
		"resume_strategy":  {"title": "Resume a strategy", "intro": "The strategy may open new positions again.", "strategies": []any{"dip-buy"}},
		"retire_strategy":  {"title": "Retire a strategy", "intro": "This is permanent. A retired strategy can never trade in this book again.", "strategies": []any{"spy-hold", "dip-buy"}},
		"owner_clear_halt": {"nothing": "The book is not halted."},
		"deposit":          {"title": "Record a $500 deposit", "intro": "For the deposit due on " + time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC).Local().Format("2 Jan 2006") + "."},
	}
	for action, fields := range want {
		got, _ := json.Marshal(actions[action])
		raw, _ := json.Marshal(fields)
		if string(got) != string(raw) {
			t.Errorf("%s: %s\n want %s", action, got, raw)
		}
	}
	svc.change(func(v *account.OwnerBookView) {
		v.Halted = true
		v.Config.FundingMode = account.SyntheticSchedule
		v.Sleeves = v.Sleeves[2:]
	})
	_, out = h.call("GET", "/api/book-actions?book=book-1", "")
	actions = out["actions"].(map[string]any)
	for action, nothing := range map[string]string{
		"pause_strategy":   "No strategy in this book can be paused.",
		"owner_clear_halt": "",
		"deposit":          "This book adds its own scheduled deposits; there is nothing to record.",
	} {
		if got := actions[action].(map[string]any)["nothing"]; got != nil && got != nothing || got == nil && nothing != "" {
			t.Errorf("%s: %v, want %q", action, got, nothing)
		}
	}
	for target, want := range map[string]int{"/api/book-actions": 400, "/api/book-actions?book=../x": 400, "/api/book-actions?book=book-2": 502} {
		if code, out := h.call("GET", target, ""); code != want {
			t.Errorf("%s: %d %v", target, code, out)
		}
	}
	if code, _ := h.call("POST", "/api/book-actions?book=book-1", ""); code != http.StatusMethodNotAllowed {
		t.Errorf("POST answered %d", code)
	}
	if w := h.do("GET", "/api/book-actions?book=book-1", nil, nil); w.Code != http.StatusUnauthorized {
		t.Errorf("without a session: %d", w.Code)
	}
}

// confirm sends a book action, checks the 409 with its terms and sends it
// again confirmed with the action ID and pin it was given.
func (h *jobsHarness) confirmBook(body string) (Confirmation, int, map[string]any) {
	h.t.Helper()
	code, out := h.call("POST", "/api/jobs", body)
	if code != http.StatusConflict || out["code"] != "confirm_required" {
		h.t.Fatalf("%s: %d %v", body, code, out)
	}
	c := Confirmation{Title: out["title"].(string), Warning: out["warning"].(string), Terms: out["terms"].(string), ActionID: out["action_id"].(string), Pin: out["pin"].(string)}
	again := strings.TrimSuffix(body, "}") + `,"confirmed":true,"action_id":"` + c.ActionID + `","pin":"` + c.Pin + `"}`
	code, out = h.call("POST", "/api/jobs", again)
	return c, code, out
}

func TestWebBookActionRunsMantikBookAfterAYes(t *testing.T) {
	h, _ := newBookHarness(t)
	c, code, out := h.confirmBook(`{"kind":"book","book":"book-1","version":7,"action":"retire_strategy","strategy":"dip-buy"}`)
	if c.Title != "Retire a strategy dip-buy?" || c.Warning != "This is permanent. A retired strategy can never trade in this book again." || c.Terms != "Paper book book-1, after change 7. Nothing is recorded if the book changes first." {
		t.Errorf("%+v", c)
	}
	if !madeHere("retire_strategy", c.ActionID) || !strings.HasPrefix(c.Pin, "confirm-") {
		t.Errorf("action ID %q, pin %q", c.ActionID, c.Pin)
	}
	want := account.OwnerBookAction{ExpectedVersion: 7, Action: "retire_strategy", StrategyID: "dip-buy"}
	if c.Pin != want.ConfirmationPin("book-1", c.ActionID) {
		t.Error("the pin is not the terms' pin")
	}
	if code != http.StatusCreated || out["title"] != "Retire a strategy dip-buy" {
		t.Fatalf("%d %v", code, out)
	}
	got := lines(h.wait(out["id"].(float64)))
	run := "ran book --api-url " + h.server.cfg.Service.String() + " --id book-1 --action retire_strategy --action-id " + c.ActionID + " --expected-version 7 --confirm " + c.Pin + " --strategy-id dip-buy"
	if !slices.Equal(got, []string{run, "has the service token"}) {
		t.Errorf("printed %q\n want %q", got, run)
	}

	c, code, out = h.confirmBook(`{"kind":"book","book":"book-1","version":7,"action":"deposit","received_at":"2026-12-11T15:04:05Z","receipt":"bank 1"}`)
	if c.ActionID != "deposit-2026-12-04" || c.Title != "Record a $500 deposit?" || code != http.StatusCreated {
		t.Fatalf("%+v %d %v", c, code, out)
	}
	if got := lines(h.wait(out["id"].(float64)))[0]; !strings.HasSuffix(got, "--amount 500 --source bank 1 --effective-at 2026-12-11T15:04:05Z") {
		t.Errorf("printed %q", got)
	}
}

func TestWebBookActionRefusesAStaleVersion(t *testing.T) {
	h, svc := newBookHarness(t)
	// The book moved on before the owner pressed the key's form button.
	code, out := h.call("POST", "/api/jobs", `{"kind":"book","book":"book-1","version":6,"action":"pause_strategy","strategy":"spy-hold"}`)
	if code != http.StatusConflict || out["code"] != "book_changed" || out["error"] != "Paper book book-1 changed after you saw it: it is now after change 7, not 6. Nothing was recorded." {
		t.Fatalf("%d %v", code, out)
	}
	// It moved on while the confirmation was open.
	body := `{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold"}`
	code, out = h.call("POST", "/api/jobs", body)
	if code != http.StatusConflict || out["code"] != "confirm_required" {
		t.Fatalf("%d %v", code, out)
	}
	svc.change(func(v *account.OwnerBookView) { v.Version = 8 })
	code, out = h.call("POST", "/api/jobs", strings.TrimSuffix(body, "}")+`,"confirmed":true,"action_id":"`+out["action_id"].(string)+`","pin":"`+out["pin"].(string)+`"}`)
	if code != http.StatusConflict || out["code"] != "book_changed" || !strings.Contains(out["error"].(string), "now after change 8, not 7. Nothing was recorded.") {
		t.Fatalf("%d %v", code, out)
	}
	if n := len(h.jobs.Jobs()); n != 0 {
		t.Fatalf("%d runs started on a stale book", n)
	}
}

func TestWebBookActionRefusesWhatTheTerminalAppWouldNotSend(t *testing.T) {
	h, _ := newBookHarness(t)
	_, out := h.call("POST", "/api/jobs", `{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold"}`)
	id, pin := out["action_id"].(string), out["pin"].(string)
	for body, want := range map[string]string{
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"dip-buy"}`:                                                                                        "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"resume_strategy","strategy":"old"}`:                                                                                           "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"owner_clear_halt"}`:                                                                                                           "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"owner_clear_halt","strategy":"spy-hold"}`:                                                                                     "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","receipt":"bank"}`:                                                                      "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"deposit","received_at":"yesterday","receipt":"bank 1"}`:                                                                       "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"deposit","received_at":"2026-12-11T15:04:05Z"}`:                                                                               "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"kill"}`:                                                                                                                       "not_allowed",
		`{"kind":"book","book":"book-1","action":"pause_strategy","strategy":"spy-hold"}`:                                                                                                   "bad_terms",
		`{"kind":"book","book":"../x","version":7,"action":"pause_strategy","strategy":"spy-hold"}`:                                                                                         "bad_book",
		`{"kind":"book","book":"book-2","version":7,"action":"pause_strategy","strategy":"spy-hold"}`:                                                                                       "book_unreadable",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","title":"mine"}`:                                                                        "not_allowed",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","command":"version"}`:                                                                   "not_allowed",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","confirmed":true}`:                                                                      "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","action_id":"` + id + `"}`:                                                              "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","confirmed":true,"action_id":"tui-pause-strategy-20261212t120000","pin":"` + pin + `"}`: "bad_terms",
		`{"kind":"book","book":"book-1","version":7,"action":"pause_strategy","strategy":"spy-hold","confirmed":true,"action_id":"` + id + `","pin":"confirm-0"}`:                           "terms_changed",
		`{"kind":"mantik","command":"version","book":"book-1"}`:                                                                                                                             "not_allowed",
		`{"kind":"systemctl","verb":"start","unit":"mantik-supervisor.service","action":"pause_strategy"}`:                                                                                  "not_allowed",
	} {
		if _, out := h.call("POST", "/api/jobs", body); out["code"] != want {
			t.Errorf("%s: %v, want %s", body, out, want)
		}
	}
	if n := len(h.jobs.Jobs()); n != 0 {
		t.Fatalf("%d runs started", n)
	}
}
