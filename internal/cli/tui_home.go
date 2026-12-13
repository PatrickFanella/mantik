package cli

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/charmbracelet/x/ansi"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
	"git.subcult.tv/subculture-collective/mantik/internal/exchangecalendar"
	"git.subcult.tv/subculture-collective/mantik/internal/forward"
	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/overview"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/socialwatch"
	"git.subcult.tv/subculture-collective/mantik/internal/words"
)

// homeData is what the home page and the line at the top of every page show.
// internal/overview gathers it, for this app and the web app alike; what
// follows here only lays it out.
type homeData struct{ overview.Overview }

func loadHome(ctx context.Context, e *tuiEnv) (tuiPane, error) {
	e.mu.Lock()
	lookups := slices.Clone(e.lookups)
	e.mu.Unlock()
	o := overview.Gather(ctx, homeSource{e}, overview.Options{Book: e.bookID(), Extra: lookups})
	h := &homeData{Overview: o}
	return tuiPane{home: h, page: h.page}, nil
}

// homeSource feeds the overview from this app's cached reads of the service.
type homeSource struct{ e *tuiEnv }

func (s homeSource) Get(ctx context.Context, path string, out any, maxAge time.Duration) error {
	raw, err := s.e.raw(ctx, path, maxAge)
	if err != nil {
		return err
	}
	if json.Unmarshal(raw, out) != nil {
		return errors.New("the service's answer could not be read; is it an older version?")
	}
	return nil
}

func (s homeSource) Units(ctx context.Context) ([]hostinfo.Unit, error) {
	units, err := s.e.units(ctx)
	out := make([]hostinfo.Unit, len(units))
	for i, u := range units {
		out[i] = hostinfo.Unit(u)
	}
	return out, err
}

func (s homeSource) Safety(ctx context.Context, u hostinfo.Unit) overview.Safety {
	r := s.e.safety(ctx, tuiUnit(u))
	return overview.Safety{Current: r.current, Text: r.text}
}

func (s homeSource) Investigations() ([]hostinfo.Investigation, error) { return s.e.notes() }
func (s homeSource) Watchlist() ([]string, error)                      { return s.e.watchlist() }
func (s homeSource) Disk() (hostinfo.Disk, bool)                       { return hostinfo.DiskSpace(s.e.dir) }

func (s homeSource) Cycles() ([]service.QualCycleRecord, error) {
	return collectorCycles(collectorSettings()["QUAL_JOURNAL"])
}

// toneOf is the terminal colour of an overview tone.
func toneOf(t overview.Tone) tone {
	switch t {
	case overview.Good:
		return toneGood
	case overview.Warn:
		return toneWarn
	case overview.Bad:
		return toneBad
	case overview.Dim:
		return toneDim
	}
	return toneNone
}

// quoteText is one line of the markets and largest moves cards.
func quoteText(q homeQuote) string {
	return clip(q.Symbol, 8) + rightText(q.Price, 12) + paint(toneOf(q.Tone), rightText(q.Move, 10))
}

// uniqueSymbols drops repeated and unreadable names and keeps the order.
func uniqueSymbols(list []string) []string {
	var out []string
	for _, s := range list {
		if stockSymbol.MatchString(s) && !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

func (h *homeData) headline(long bool) []string { return headlineOf(h.Overview, long) }

// marketWord is the market's state for the line at the top of every page.
func marketWord(p exchangecalendar.Phase) string {
	switch p {
	case exchangecalendar.Regular:
		return "market open"
	case exchangecalendar.Closed:
		return "market closed"
	case exchangecalendar.Overnight:
		return "overnight trading"
	}
	return string(p)
}

const localClock = "Mon 15:04"

// until says how far away a time is.
func until(d time.Duration) string { return words.Until(d) }

func (h *homeData) page(width int) []string {
	columns := 1
	if width >= 150 {
		columns = 3
	} else if width >= 92 {
		columns = 2
	}
	const gap = 3
	w := (width - gap*(columns-1)) / columns
	m := homeModelOf(h.Overview, time.Now())
	cards := [][]string{m.accountCard(w), m.marketCard(), m.bookCard(w), m.windowCard(w), m.socialCard(w), m.moverCard(), m.feedCard(w), m.unitCard(), m.noteCard(w)}
	stacks := make([][]string, columns)
	for _, card := range cards {
		if len(card) == 0 {
			continue
		}
		shortest := 0
		for i := range stacks {
			if len(stacks[i]) < len(stacks[shortest]) {
				shortest = i
			}
		}
		stacks[shortest] = append(append(stacks[shortest], card...), "")
	}
	out := h.attentionLines(width)
	for i := range slices.Max([]int{len(stacks[0]), len(stacks[columns-1]), len(stacks[columns/2])}) {
		var parts []string
		for _, s := range stacks {
			line := ""
			if i < len(s) {
				line = s[i]
			}
			parts = append(parts, clip(line, w))
		}
		out = append(out, strings.Join(parts, strings.Repeat(" ", gap)))
	}
	return out
}

func (h *homeData) attentionLines(width int) []string {
	if len(h.Attention) == 0 {
		return []string{"", paint(toneGood, "✓ Nothing needs your attention."), ""}
	}
	out := []string{"", titleLine("Needs your attention")}
	for _, a := range h.Attention {
		text := a.Text
		if where := a.Where.String(); where != "" {
			text += " See " + where + "."
		}
		for i, line := range wrapText(text, width-2) {
			mark := "  "
			if i == 0 {
				mark = "• "
			}
			out = append(out, paint(toneOf(a.Tone), mark+line))
		}
	}
	return append(out, "")
}

func card(title string, lines []string) []string {
	if len(lines) == 0 {
		return nil
	}
	return append([]string{titleLine(title)}, lines...)
}

func (m homeModel) accountCard(width int) []string {
	a := m.Account
	if a.Note != "" {
		return card(a.Title, paragraph(toneOf(a.NoteTone), a.Note, width))
	}
	return card(a.Title, factsText(a.Facts, width))
}

// factsText draws aligned facts, painting the values that have a tone.
func factsText(facts []homeFact, width int) []string {
	pairs := make([][2]string, len(facts))
	for i, f := range facts {
		pairs[i] = [2]string{f.Label, f.Text}
	}
	out := factLines(pairs, width)
	for i, f := range facts {
		if f.Tone != "" && i < len(out) {
			out[i] = strings.Replace(out[i], f.Text, paint(toneOf(f.Tone), f.Text), 1)
		}
	}
	return out
}

func accountFacts(a brokerAccount, width int) []string {
	if a.Failure != "" {
		return paragraph(toneBad, a.Failure, width)
	}
	return factsText(accountText(a, time.Now()).Facts, width)
}

func signedDollars(v float64) string {
	if !known(v) {
		return "—"
	}
	text := usd(strconv.FormatFloat(v, 'f', 2, 64))
	if v >= 0 {
		text = "+" + text
	}
	return text
}

func (m homeModel) marketCard() []string {
	var lines []string
	for _, q := range m.Markets.Quotes {
		lines = append(lines, quoteText(q))
	}
	if m.Markets.More != "" {
		lines = append(lines, paint(toneDim, m.Markets.More))
	}
	return card("Markets", lines)
}

func (m homeModel) moverCard() []string {
	var lines []string
	for _, q := range m.Movers {
		lines = append(lines, quoteText(q))
	}
	return card("Largest moves", lines)
}

func rightText(s string, width int) string {
	return strings.Repeat(" ", max(0, width-ansi.StringWidth(s))) + s
}

// bookState says whether a paper book can trade.
func bookState(v account.OwnerBookView) (string, tone) {
	state, t := overview.BookState(v)
	return state, toneOf(t)
}

func (m homeModel) bookCard(width int) []string {
	b := m.Book
	if b == nil {
		return nil
	}
	lines := factsText(b.Facts, width)
	lines = append(lines, paint(toneDim, clip("State", 10))+"  "+paint(toneOf(b.StateTone), b.State))
	return card(b.Title, lines)
}

// trimDecimal drops the zeros a stored decimal ends with.
func trimDecimal(s string) string {
	if strings.Contains(s, ".") {
		s = strings.TrimRight(strings.TrimRight(s, "0"), ".")
	}
	return plainText(s)
}

// windowState says where a forward window is in its life.
func windowState(w forward.Record, all []forward.Record, now time.Time) (string, tone) {
	state, t := overview.WindowState(w, all, now)
	return state, toneOf(t)
}

// windowEntryEnd is when a window stops opening new positions.
func windowEntryEnd(d forward.Declaration) time.Time { return d.EntryEnd() }

// holdingText says how long a window holds each position.
func holdingText(d forward.Declaration) string {
	if d.HoldToWindowEnd {
		return "as long as its rule says, until the window ends"
	}
	return "at most " + plural(int(d.MaxHoldingSeconds/86400), "day")
}

func (m homeModel) windowCard(width int) []string {
	var lines []string
	for _, w := range m.Windows.Windows {
		lines = append(lines, w.Head+"  "+paint(toneOf(w.Tone), w.State))
		lines = append(lines, factsText(w.Facts, width)...)
	}
	if t := m.Windows.NextRun; t != "" {
		lines = append(lines, factsText([]homeFact{{Label: "Next run", Text: t}}, width)...)
	}
	if t := m.Windows.Safety; t != "" {
		lines = append(lines, paint(toneDim, clip("Safety", 8))+"  "+paint(toneOf(m.Windows.SafetyTone), t))
	}
	if t := m.Windows.LastRun; t != "" {
		lines = append(lines, factsText([]homeFact{{Label: "Last run", Text: t}}, width)...)
	}
	return card("Trading windows", lines)
}

func (m homeModel) socialCard(width int) []string {
	if m.Posts == nil {
		return nil
	}
	lines := []string{paint(toneDim, m.Posts.Following)}
	for _, p := range m.Posts.Latest {
		lines = append(lines, truncateRunes(p, width))
	}
	return card("Latest posts", lines)
}

func (m homeModel) feedCard(width int) []string {
	if m.Data == nil {
		return nil
	}
	var lines []string
	for _, f := range m.Data.Feeds {
		lines = append(lines, clip(f.Label, 22)+paint(toneOf(f.Tone), f.Text))
	}
	for _, l := range m.Data.Lines {
		lines = append(lines, paint(toneDim, l))
	}
	return card("Live data", lines)
}

func (m homeModel) unitCard() []string {
	var lines []string
	for _, u := range m.Services {
		lines = append(lines, clip(u.Label, 24)+" "+paint(toneOf(u.Tone), u.Text))
	}
	return card("Background services", lines)
}

func (m homeModel) noteCard(width int) []string {
	var lines []string
	for _, n := range m.Notes {
		lines = append(lines, truncateRunes(n.At+"  "+n.Symbol+"  "+n.Text, width))
	}
	if len(lines) == 0 {
		lines = paragraph(toneDim, "None yet. Press i to investigate a stock.", width)
	}
	return card("Investigations", lines)
}

// capabilityName turns a capability into words.
func capabilityName(name string) string { return overview.CapabilityName(name) }

// watchName is how a followed account is called.
func watchName(w socialwatch.WatchView) string { return overview.WatchName(w) }

func watchNames(c socialwatch.Catalog) map[string]string {
	out := map[string]string{}
	for _, w := range c.Watches {
		out[w.Policy.Command.Policy.AccountID] = watchName(w)
	}
	return out
}
