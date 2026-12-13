package cli

import (
	"bytes"
	"cmp"
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
	"git.subcult.tv/subculture-collective/mantik/internal/alpaca"
	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/overview"
)

// homePlaces are the sections the overview's alerts name, read from the calls
// to alert in internal/overview/overview.go, the same way the web app's Home
// links them. Each must be a tab and section title of the terminal app.
func homePlaces(t *testing.T) []overview.Place {
	t.Helper()
	file, err := parser.ParseFile(token.NewFileSet(), filepath.Join("..", "overview", "overview.go"), nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var places []overview.Place
	ast.Inspect(file, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		if id, isID := call.Fun.(*ast.Ident); !isID || id.Name != "alert" || len(call.Args) < 4 {
			return true
		}
		var p overview.Place
		for i, dst := range []*string{&p.Tab, &p.Section} {
			lit, isLit := call.Args[len(call.Args)-2+i].(*ast.BasicLit)
			if !isLit || lit.Kind != token.STRING {
				t.Fatalf("an alert names its place with something other than two string literals, at %v", call.Pos())
			}
			*dst, _ = strconv.Unquote(lit.Value)
		}
		if !slices.Contains(places, p) {
			places = append(places, p)
		}
		return true
	})
	slices.SortFunc(places, func(a, b overview.Place) int { return cmp.Compare(a.String(), b.String()) })
	return places
}

func TestHomePlacesAreTerminalSections(t *testing.T) {
	places := homePlaces(t)
	if len(places) < 5 {
		t.Fatalf("found only %v; has overview.go changed how it raises alerts?", places)
	}
	for _, p := range places {
		found := false
		for _, tab := range tuiTabs() {
			for _, s := range tab.sections {
				found = found || tab.title == p.Tab && s.title == p.Section
			}
		}
		if !found {
			t.Errorf("an overview alert points to %q, which is no tab and section title of the terminal app", p)
		}
	}
}

// homeCase is one overview and what Home's cards say of it.
type homeCase struct {
	Name     string            `json:"name"`
	Now      time.Time         `json:"now"`
	Overview overview.Overview `json:"overview"`
	Model    homeModel         `json:"model"`
}

func homeFixtureOverviews() []homeCase {
	at := time.Date(2026, 12, 14, 15, 0, 0, 0, time.UTC) // a Monday, in regular hours
	bad := func(text string, where ...string) overview.Item {
		item := overview.Item{Tone: overview.Bad, Text: text}
		if len(where) == 2 {
			item.Where = overview.Place{Tab: where[0], Section: where[1]}
		}
		return item
	}
	move := func(v float64) *float64 { return &v }
	open := overview.Overview{
		At: at,
		Attention: []overview.Item{
			bad("The supervisor's safety check does not pass (quote stale).", "System", "Services"),
			{Tone: overview.Warn, Text: "Daily stock prices is not working (daily bars stale).", Where: overview.Place{Tab: "System", Section: "Health"}},
			{Tone: overview.Warn, Text: "The disk is nearly full (12G free, 2%)."},
		},
		Failed: []overview.Failure{{Parts: []string{"the investigations"}, Reason: "The investigations folder cannot be read."}},
		Account: overview.Account{Configured: true, Status: alpaca.PaperAccountStatus{
			Status: "ACTIVE", Equity: "100412.3456", LastEquity: "100000", Cash: "95000", BuyingPower: "190000", MarketOpen: true,
			NextOpen: at.Add(18 * time.Hour), NextClose: at.Add(time.Hour),
			Positions: []alpaca.PaperHolding{{Symbol: "SPY"}, {Symbol: "QQQ"}},
		}},
		BookID: "evidence25-book-2",
		Books:  []string{"evidence25-book-2"},
		Book: &overview.Book{State: "paused (quote stale)", Tone: overview.Warn, View: account.OwnerBookView{
			Config: account.CappedConfig{ID: "evidence25-book-2"}, Equity: "2003.500000000", Cash: "1500.250000000",
			Positions: map[string]string{"SPY": "1.500000000", "QQQ": "2.000000000"},
			Sleeves:   []account.OwnerSleeveView{{}, {}},
		}},
		Windows: []overview.Window{
			{ID: "rehearsal-window-3", Rehearsal: true, Strategy: "Hold SPY", State: "opens in 3 hours", Tone: overview.Warn, Start: at.Add(3 * time.Hour), EntryEnd: at.Add(24 * 150 * time.Hour)},
			{ID: "window-9", Strategy: "Buy and hold", State: "open", Tone: overview.Good, Start: at.Add(-72 * time.Hour), EntryEnd: at.Add(24 * time.Hour)},
		},
		Safety:  overview.Safety{Text: "quote stale"},
		LastRun: &overview.Run{At: at.Add(-5 * time.Hour), State: "collected", Tone: overview.Good},
		Markets: overview.Markets{Quotes: []overview.Quote{
			{Symbol: "SPY", Price: 612.34, Move: move(0.5)}, {Symbol: "QQQ", Price: 0.4321, Move: move(-1.25)}, {Symbol: "AAPL", Price: 1234.5, Move: move(0.001)},
			{Symbol: "MSFT", Price: 400, Move: nil}, {Symbol: "A", Price: 10}, {Symbol: "B", Price: 11}, {Symbol: "C", Price: 12}, {Symbol: "D", Price: 13}, {Symbol: "E", Price: 14},
			{Symbol: "F", Price: 15}, {Symbol: "G", Price: 16}, {Symbol: "H", Price: 17},
		}},
		Posts: &overview.Posts{Following: 3, Latest: []overview.Post{
			{At: at.Add(-time.Hour), Account: "someone.bsky.social", Text: "$SPY looks fine"},
			{At: at.Add(-30 * time.Hour), Account: "other.bsky.social", Text: "(reply) thanks"},
			{At: time.Date(2025, 6, 1, 12, 0, 0, 0, time.UTC), Account: "old.bsky.social", Text: "an old post"},
		}},
		Data: &overview.Data{
			Feeds:  []overview.Feed{{ID: "daily_bars", Label: "Daily stock prices", State: "stale", Tone: overview.Bad}, {ID: "market_scan", Label: "Market scan", State: "up to date", Tone: overview.Good}, {ID: "sec_copy_intake", Label: "SEC insider filings", State: "off", Tone: overview.Dim}},
			Prices: &overview.Prices{Stocks: 13250, Last: "2026-12-11"}, CashRates: []overview.CashRate{{Percent: "4.3500", Last: "2026-12-11"}},
		},
		Notes: []overview.Note{{At: at.Add(-2 * time.Hour), Symbol: "ACHR", Text: "Archer's backlog grew."}, {At: at.Add(-50 * time.Hour), Symbol: "LEE", Text: "An officer bought $120,000."}},
		Services: []hostinfo.Unit{
			{Unit: "mantik-supervisor.service", Active: "active", Sub: "running"},
			{Unit: "mantik-qual-collect.timer", Active: "active", Sub: "waiting", Next: at.Add(18*time.Hour + 45*time.Minute), Timed: true},
			{Unit: "mantik-trial-supervisor.service", Active: "inactive", Sub: "dead"},
			{Unit: "mantik-research.timer", Active: "active", Sub: "waiting", Next: at.Add(time.Hour)},
			{Unit: "mantik-backup.service", Active: "inactive", Sub: "dead", Timed: true},
			{Unit: "mantik-safety-quotes.service", Active: "failed", Sub: "failed"},
			{Unit: "mantik", Active: "active", Sub: "Up 3 hours (healthy)", Docker: true},
		},
	}
	for i := range 6 { // ten and more stocks with a move make the largest-moves card
		m := float64(i*2) - 5
		open.Markets.Movers = append(open.Markets.Movers, overview.Quote{Symbol: string(rune('A'+i)) + "X", Price: 20 + float64(i), Move: move(m)})
	}
	open.Markets.Movers = append(open.Markets.Movers, overview.Quote{Symbol: "SPY", Price: 612.34, Move: move(0.5)}, overview.Quote{Symbol: "QQQ", Price: 0.4321, Move: move(-1.25)}, overview.Quote{Symbol: "TINY", Price: 0.0012, Move: move(0.004)}, overview.Quote{Symbol: "BIG", Price: 12345.6, Move: move(-40)})
	slices.SortFunc(open.Markets.Movers, func(a, b overview.Quote) int { return cmp.Compare(*b.Move, *a.Move) })

	closed := open
	closed.At = time.Date(2026, 12, 13, 15, 0, 0, 0, time.UTC) // a Sunday
	closed.Account.Status.MarketOpen = false
	closed.Account.Status.Blocked = true
	closed.Account.Status.NextOpen = time.Date(2026, 12, 14, 14, 30, 0, 0, time.UTC)
	closed.Attention = nil
	closed.Book = &overview.Book{State: "halted", Tone: overview.Bad, View: account.OwnerBookView{Config: account.CappedConfig{ID: "trial-book"}, EquityUnavailable: "no_quote"}}
	closed.Windows = nil
	closed.LastRun = nil
	closed.Posts = &overview.Posts{Following: 1}
	closed.Data = &overview.Data{}
	closed.Notes = nil
	closed.Services = nil
	closed.Markets = overview.Markets{}

	overnight := closed
	overnight.At = time.Date(2026, 12, 14, 3, 0, 0, 0, time.UTC) // 22:00 in New York on Sunday evening
	overnight.Account.Status.Equity = "99000"
	overnight.Account.Status.LastEquity = "99000"
	overnight.Safety = overview.Safety{Current: true}

	failed := overview.Overview{
		At:        at,
		Attention: []overview.Item{bad("Cannot read the paper account. The Mantik service cannot be reached.")},
		Failed:    []overview.Failure{{Parts: []string{"the paper account", "the markets"}, Reason: "The Mantik service cannot be reached."}},
		Account:   overview.Account{Configured: true, Failure: "Alpaca refused the request."},
	}
	none := overview.Overview{At: at}
	return []homeCase{{Name: "open", Now: at.Add(30 * time.Second), Overview: open}, {Name: "closed", Now: closed.At.Add(time.Minute), Overview: closed}, {Name: "overnight", Now: overnight.At, Overview: overnight}, {Name: "unreadable", Now: at, Overview: failed}, {Name: "no account", Now: at, Overview: none}}
}

// TestWebHomeFixture writes some overviews and what homeModelOf makes of them,
// in the UTC zone. The web app's tests read the file and expect its Home to
// give the same words, numbers and tones. Run with UPDATE_WEB_FIXTURES=1 to
// rewrite it.
func TestWebHomeFixture(t *testing.T) {
	zone := time.Local
	time.Local = time.UTC
	t.Cleanup(func() { time.Local = zone })

	cases := homeFixtureOverviews()
	for i, c := range cases {
		// The web app reads the overview as JSON, so the model is made of the
		// JSON's overview, with what encoding/json drops.
		raw, err := json.Marshal(c.Overview)
		if err != nil {
			t.Fatal(err)
		}
		var read overview.Overview
		if err := json.Unmarshal(raw, &read); err != nil {
			t.Fatal(err)
		}
		cases[i].Overview = read
		cases[i].Model = homeModelOf(read, c.Now)
	}
	want, err := json.MarshalIndent(struct {
		Places []overview.Place `json:"places"`
		Cases  []homeCase       `json:"cases"`
	}{homePlaces(t), cases}, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, '\n')
	path := filepath.Join("..", "..", "web", "src", "sections", "testdata", "home.json")
	if os.Getenv("UPDATE_WEB_FIXTURES") != "" {
		if err := os.WriteFile(path, want, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Errorf("web/src/sections/testdata/home.json is out of date; run UPDATE_WEB_FIXTURES=1 go test -run TestWebHomeFixture ./internal/cli")
	}
}
