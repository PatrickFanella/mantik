package cli

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/hostjob"
	"git.subcult.tv/subculture-collective/mantik/internal/loopbacktest"
	"git.subcult.tv/subculture-collective/mantik/internal/overview"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
	"git.subcult.tv/subculture-collective/mantik/internal/web"
)

// TestWebBookChild is mantik book for TestWebBookActionRefusedByTheService:
// that test's web server starts this test binary with the arguments it built,
// and the binary runs them as the mantik command does.
func TestWebBookChild(t *testing.T) {
	if os.Getenv("MANTIK_WEB_BOOK_CHILD") != "1" {
		t.Skip("runs only as the mantik command of TestWebBookActionRefusedByTheService")
	}
	if err := Run(context.Background(), flag.Args(), os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, "mantik:", err)
		os.Exit(1)
	}
	os.Exit(0)
}

// noHost is a machine with nothing on it; the book routes do not read it.
type noHost struct{}

func (noHost) Units(context.Context) ([]hostinfo.Unit, error)        { return nil, nil }
func (noHost) Log(context.Context, hostinfo.Unit) ([]string, error)  { return nil, nil }
func (noHost) Safety(context.Context, hostinfo.Unit) overview.Safety { return overview.Safety{} }
func (noHost) Investigations() ([]hostinfo.Investigation, error)     { return nil, nil }
func (noHost) Watchlist() ([]string, error)                          { return nil, nil }
func (noHost) Cycles() ([]service.QualCycleRecord, error)            { return nil, nil }
func (noHost) Disk() (hostinfo.Disk, bool)                           { return hostinfo.Disk{}, false }

// TestWebBookActionRefusedByTheService clears a halt from mantik web the
// whole way, against an in-memory service: the web server checks the book's
// version and builds the terms, the owner says yes, and mantik book sends
// them. Another writer changes the book in between, so the service refuses
// the stale version. Nothing is recorded, and the run ends with mantik
// book's reason, which the page shows when the run ends.
func TestWebBookActionRefusedByTheService(t *testing.T) {
	ctx := t.Context()
	store := storage.NewMemory()
	at := time.Now().UTC().Add(-time.Second)
	cfg := account.DefaultCappedConfig("web-book", "isolated-paper", account.Cash, at.AddDate(0, 0, -9))
	b, err := store.CreateCappedBook(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if b, err = store.ApplyCappedBook(ctx, cfg.ID, b.Version, account.BookCommand{ID: "fixture-halt", Kind: "halt", At: at}); err != nil {
		t.Fatal(err)
	}
	const token = "isolated-web-book-token"
	handler := service.Handler(store, token)
	var changed atomic.Bool
	svc := httptest.NewServer(loopbacktest.GoClientOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The other writer, just before mantik book's action arrives.
		if r.Method == http.MethodPost && strings.Contains(r.URL.Path, "/owner-controls/") && changed.CompareAndSwap(false, true) {
			cur, err := store.CappedBook(r.Context(), cfg.ID)
			if err == nil {
				_, err = store.ApplyCappedBook(r.Context(), cfg.ID, cur.Version, account.BookCommand{ID: "fixture-halt-again", Kind: "halt", At: time.Now().UTC()})
			}
			if err != nil {
				t.Error(err)
			}
		}
		handler.ServeHTTP(w, r)
	})))
	defer svc.Close()

	bin := filepath.Join(t.TempDir(), "mantik")
	quoted := "'" + strings.ReplaceAll(os.Args[0], "'", `'\''`) + "'"
	if err := os.WriteFile(bin, []byte("#!/bin/sh\nMANTIK_WEB_BOOK_CHILD=1 exec "+quoted+" -test.run='^TestWebBookChild$' -- \"$@\"\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	secret, err := web.LoadSecret(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	jobs := hostjob.NewRunner(ctx)
	defer jobs.StopAll()
	u, _ := url.Parse(svc.URL)
	server, err := web.New(web.Config{Service: u, Token: token, Secret: secret, Host: noHost{}, App: fstest.MapFS{}, Jobs: jobs, Binary: bin})
	if err != nil {
		t.Fatal(err)
	}
	site := &url.URL{Scheme: "https", Host: "mantik.example.ts.net"}
	link, err := web.SignInLink(site, secret, time.Now(), web.DefaultLinkLife)
	if err != nil {
		t.Fatal(err)
	}
	signIn := httptest.NewRequest("POST", "/sign-in", strings.NewReader(url.Values{"code": {link}}.Encode()))
	signIn.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	w := httptest.NewRecorder()
	server.ServeHTTP(w, signIn)
	if w.Code != http.StatusSeeOther {
		t.Fatalf("sign-in: %d", w.Code)
	}
	cookie := w.Result().Cookies()[0]
	call := func(method, target, body string) (int, map[string]any) {
		t.Helper()
		var in io.Reader
		if body != "" {
			in = strings.NewReader(body)
		}
		r := httptest.NewRequest(method, target, in)
		r.AddCookie(cookie)
		r.Header.Set("Sec-Fetch-Site", "same-origin")
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		server.ServeHTTP(w, r)
		if strings.Contains(w.Body.String(), token) {
			t.Fatalf("%s %s: the token reached the browser", method, target)
		}
		var out map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return w.Code, out
	}

	code, offers := call("GET", "/api/book-actions?book=web-book", "")
	if code != http.StatusOK || offers["version"] != float64(b.Version) {
		t.Fatalf("%d %v", code, offers)
	}
	body := `{"kind":"book","book":"web-book","version":` + strconv.FormatInt(b.Version, 10) + `,"action":"owner_clear_halt"}`
	code, ask := call("POST", "/api/jobs", body)
	if code != http.StatusConflict || ask["title"] != "Clear the halt?" {
		t.Fatalf("%d %v", code, ask)
	}
	code, started := call("POST", "/api/jobs", strings.TrimSuffix(body, "}")+`,"confirmed":true,"action_id":"`+ask["action_id"].(string)+`","pin":"`+ask["pin"].(string)+`"}`)
	if code != http.StatusCreated {
		t.Fatalf("%d %v", code, started)
	}
	j, _ := jobs.Job(int(started["id"].(float64)))
	select {
	case <-j.Done():
	case <-time.After(60 * time.Second):
		t.Fatal("mantik book did not end")
	}
	code, run := call("GET", "/api/jobs/"+strconv.Itoa(j.ID), "")
	lines, _ := json.Marshal(run["lines"])
	if code != http.StatusOK || run["state"] != "failed" || !strings.Contains(string(lines), "mantik: owner service refused the action (HTTP 409): the book changed since that version") || !strings.Contains(string(lines), "nothing was recorded") {
		t.Fatalf("%d %v", code, run)
	}
	t.Log(string(lines))
	after, err := store.CappedBook(ctx, cfg.ID)
	if err != nil || !changed.Load() || after.Version != b.Version+1 {
		t.Fatalf("version %d after %d: %v", after.Version, b.Version, err)
	}
	view, err := account.ReadOwnerBook(after, time.Now().UTC())
	if err != nil || !view.Halted {
		t.Fatalf("the halt was cleared: %v", err)
	}
}
