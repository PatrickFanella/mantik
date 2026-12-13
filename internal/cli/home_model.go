package cli

import (
	"fmt"
	"math"
	"strings"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/overview"
)

// homeModel is what Home's cards say, as plain text with a tone, before
// either app lays it out: the terminal app in columns and colours, the web app
// in cards. It holds every word and number the cards show beyond what the
// overview already holds as text, so the web app's copy of this code
// (web/src/sections/home.ts) is tested against Go's answers (TestWebHomeFixture)
// and cannot drift from the terminal app.
//
// Times are written in the machine's zone, as the terminal app writes them;
// now is the clock for "today" in a time.
type homeModel struct {
	// Headline is the account summary on the top line: equity, its move, the
	// market's session and how many things need attention.
	Headline []string    `json:"headline"`
	Account  homeAccount `json:"account"`
	Markets  homeMarkets `json:"markets"`
	Book     *homeBook   `json:"book,omitempty"`
	Windows  homeWindows `json:"windows"`
	Posts    *homePosts  `json:"posts,omitempty"`
	Movers   []homeQuote `json:"movers"`
	Data     *homeLive   `json:"data,omitempty"`
	Services []homeFact  `json:"services"`
	Notes    []homeNote  `json:"notes"`
}

// homeFact is a label and its value; the tone paints the value.
type homeFact struct {
	Label string        `json:"label"`
	Text  string        `json:"text"`
	Tone  overview.Tone `json:"tone,omitempty"`
}

// homeQuote is a stock's price and its move since the last close.
type homeQuote struct {
	Symbol string        `json:"symbol"`
	Price  string        `json:"price"`
	Move   string        `json:"move"`
	Tone   overview.Tone `json:"tone"`
}

// homeAccount is the account card. Note stands for the card when the account
// is not configured or could not be read.
type homeAccount struct {
	Title    string        `json:"title"`
	Note     string        `json:"note,omitempty"`
	NoteTone overview.Tone `json:"note_tone,omitempty"`
	Facts    []homeFact    `json:"facts"`
}

// homeMarkets are the first ten quotes; More says how many are left.
type homeMarkets struct {
	Quotes []homeQuote `json:"quotes"`
	More   string      `json:"more,omitempty"`
}

// homeHolding is a stock the paper book holds and how many shares.
type homeHolding struct {
	Symbol string `json:"symbol"`
	Shares string `json:"shares"`
}

// homeNote is a saved investigation; the card writes it as At, Symbol, Text.
type homeNote struct {
	At     string `json:"at"`
	Symbol string `json:"symbol"`
	Text   string `json:"text"`
}

// homeBook is the paper book card. Holds is the stocks in the book, as the
// "Holds" fact lists them.
type homeBook struct {
	Title     string        `json:"title"`
	Holds     []homeHolding `json:"holds"`
	Facts     []homeFact    `json:"facts"`
	State     string        `json:"state"`
	StateTone overview.Tone `json:"state_tone"`
}

// homeWindow is one trading window.
type homeWindow struct {
	Head  string        `json:"head"`
	State string        `json:"state"`
	Tone  overview.Tone `json:"tone"`
	Facts []homeFact    `json:"facts"`
}

// homeWindows is the trading windows card.
type homeWindows struct {
	Windows []homeWindow `json:"windows"`
	NextRun string       `json:"next_run,omitempty"`
	// Safety is the supervisor's safety check; empty without a supervisor.
	Safety     string        `json:"safety,omitempty"`
	SafetyTone overview.Tone `json:"safety_tone,omitempty"`
	LastRun    string        `json:"last_run,omitempty"`
}

// homePosts is the latest posts card.
type homePosts struct {
	Following string   `json:"following"`
	Latest    []string `json:"latest"`
}

// homeLive is the live data card: each feed, then plain lines.
type homeLive struct {
	Feeds []homeFact `json:"feeds"`
	Lines []string   `json:"lines"`
}

// homeModelOf writes the overview's cards. now is the clock the page is
// drawn at.
func homeModelOf(o overview.Overview, now time.Time) homeModel {
	a := brokerAccount(o.Account)
	m := homeModel{
		Headline: headlineOf(o, true),
		Account:  accountText(a, now),
		Markets:  homeMarkets{Quotes: []homeQuote{}},
		Movers:   []homeQuote{},
		Windows:  windowsText(o, now),
		Services: []homeFact{},
		Notes:    []homeNote{},
	}
	for i, q := range o.Markets.Quotes {
		if i == 10 {
			m.Markets.More = fmt.Sprintf("and %d more in Stocks", len(o.Markets.Quotes)-i)
			break
		}
		m.Markets.Quotes = append(m.Markets.Quotes, quoteOf(q))
	}
	if b := o.Book; b != nil {
		v := b.View
		equity := usd(v.Equity)
		if v.EquityUnavailable != "" {
			equity = "unknown (" + strings.ReplaceAll(plainText(v.EquityUnavailable), "_", " ") + ")"
		}
		holds, held := []homeHolding{}, []string{}
		for _, s := range sortedKeys(v.Positions) {
			holds = append(holds, homeHolding{Symbol: s, Shares: trimDecimal(v.Positions[s])})
			held = append(held, s+" "+trimDecimal(v.Positions[s]))
		}
		heldText := strings.Join(held, ", ")
		if heldText == "" {
			heldText = "nothing"
		}
		m.Book = &homeBook{
			Title:     "Paper book " + v.Config.ID,
			Holds:     holds,
			Facts:     []homeFact{{Label: "Equity", Text: equity}, {Label: "Cash", Text: usd(v.Cash)}, {Label: "Holds", Text: heldText}, {Label: "Strategies", Text: compact(float64(len(v.Sleeves)))}},
			State:     b.State,
			StateTone: b.Tone,
		}
	}
	if p := o.Posts; p != nil {
		m.Posts = &homePosts{Following: "Following " + plural(p.Following, "account"), Latest: []string{}}
		for _, post := range p.Latest {
			m.Posts.Latest = append(m.Posts.Latest, shortTimeAt(post.At, now)+"  "+post.Account+": "+post.Text)
		}
	}
	if n := len(o.Markets.Movers); n >= 10 {
		for _, q := range append(append([]overview.Quote{}, o.Markets.Movers[:4]...), o.Markets.Movers[n-4:]...) {
			m.Movers = append(m.Movers, quoteOf(q))
		}
	}
	if d := o.Data; d != nil {
		m.Data = &homeLive{Feeds: []homeFact{}, Lines: []string{}}
		for _, f := range d.Feeds {
			m.Data.Feeds = append(m.Data.Feeds, homeFact{Label: f.Label, Text: f.State, Tone: f.Tone})
		}
		if p := d.Prices; p != nil {
			m.Data.Lines = append(m.Data.Lines, plural(p.Stocks, "stock")+" with daily prices, to "+p.Last)
		}
		for _, r := range d.CashRates {
			m.Data.Lines = append(m.Data.Lines, "Cash rate "+trimDecimal(r.Percent)+"% on "+r.Last)
		}
	}
	for _, u := range o.Services {
		state, t := tuiUnit(u).state()
		m.Services = append(m.Services, homeFact{Label: strings.TrimPrefix(u.Unit, "mantik-"), Text: state, Tone: toneWord(t)})
	}
	for _, n := range o.Notes {
		m.Notes = append(m.Notes, homeNote{At: shortTimeAt(n.At, now), Symbol: n.Symbol, Text: n.Text})
	}
	return m
}

// accountText is the account card's words, and Portfolio's Holdings uses the
// same facts. The web app's Portfolio › Holdings (web/src/sections/portfolio.ts)
// copies them; TestWebPortfolioFixture keeps the two the same.
func accountText(a brokerAccount, now time.Time) homeAccount {
	switch {
	case !a.Configured:
		return homeAccount{Title: "Paper account", Note: "The service was started without an Alpaca paper account.", NoteTone: overview.Dim, Facts: []homeFact{}}
	case a.Failure != "":
		return homeAccount{Title: "Alpaca paper account", Note: a.Failure, NoteTone: overview.Bad, Facts: []homeFact{}}
	}
	s := a.Status
	dollars, move := dayMove(s)
	status := strings.ToLower(s.Status)
	if s.Blocked {
		status += ", trading blocked"
	}
	today := "—"
	if known(move) {
		today = signedDollars(dollars) + " (" + percent(move) + ")"
	}
	return homeAccount{Title: "Alpaca paper account", Facts: []homeFact{
		{Label: "Equity", Text: usd(s.Equity)},
		{Label: "Last move", Text: today, Tone: moveWord(move)},
		{Label: "Cash", Text: usd(s.Cash)},
		{Label: "Buying power", Text: usd(s.BuyingPower)},
		{Label: "Holdings", Text: compact(float64(len(s.Positions)))},
		{Label: "Market", Text: a.marketState(now)},
		{Label: "Status", Text: status},
	}}
}

func windowsText(o overview.Overview, now time.Time) homeWindows {
	out := homeWindows{Windows: []homeWindow{}}
	for _, w := range o.Windows {
		kind := "Window"
		if w.Rehearsal {
			kind = "Rehearsal"
		}
		out.Windows = append(out.Windows, homeWindow{Head: kind + " " + w.ID, State: w.State, Tone: w.Tone, Facts: []homeFact{
			{Label: "Strategy", Text: w.Strategy},
			{Label: "Trades", Text: w.Start.Local().Format("2 Jan 2006") + " to " + w.EntryEnd.Local().Format("2 Jan 2006")},
		}})
	}
	for _, u := range o.Services {
		if !u.Next.IsZero() && u.Unit == "mantik-qual-collect.timer" {
			out.NextRun = u.Next.Local().Format("Mon 2 Jan 15:04") + ", " + until(u.Next.Sub(o.At))
			break
		}
	}
	switch {
	case o.Safety.Current:
		out.Safety, out.SafetyTone = "checks pass", overview.Good
	case o.Safety.Text != "" && o.Account.MarketClosed(): // there are no prices to check with
		out.Safety = "waits for regular hours"
	case o.Safety.Text != "":
		out.Safety, out.SafetyTone = o.Safety.Text, overview.Bad
	}
	if c := o.LastRun; c != nil {
		out.LastRun = c.State + " at " + shortTimeAt(c.At, now)
	}
	return out
}

// headlineOf is the account summary that stays on every screen. The long form
// adds the day's move and the market's session.
func headlineOf(o overview.Overview, long bool) []string {
	out := []string{}
	if a := brokerAccount(o.Account); a.Configured && a.Failure == "" {
		text := usd(a.Status.Equity)
		if _, move := dayMove(a.Status); long && known(move) {
			text += " " + percent(move)
		}
		out = append(out, text)
		if long {
			out = append(out, marketWord(a.phase(o.At)))
		}
	}
	if n := len(o.Attention); n > 0 {
		out = append(out, "⚠ "+compact(float64(n)))
	}
	return out
}

func quoteOf(q overview.Quote) homeQuote {
	move := math.NaN()
	if q.Move != nil {
		move = *q.Move
	}
	return homeQuote{Symbol: q.Symbol, Price: price(q.Price), Move: percent(move), Tone: moveWord(move)}
}

// toneWord is the overview's word for a terminal tone.
func toneWord(t tone) overview.Tone {
	switch t {
	case toneGood:
		return overview.Good
	case toneWarn:
		return overview.Warn
	case toneBad:
		return overview.Bad
	case toneDim:
		return overview.Dim
	}
	return ""
}
