package cli

import (
	"fmt"
	"strconv"
	"strings"

	"git.subcult.tv/subculture-collective/mantik/internal/theory"
)

// theoryCheckKey matches a check to its theory's row.
func theoryCheckKey(set string, number int) string { return set + " " + strconv.Itoa(number) }

// theoryCheckCell says where a theory's history check stands.
func theoryCheckCell(t theory.Theory, c *theory.Check) tuiCell {
	switch {
	case t.Status == theory.Dropped:
		return toneCell("—", toneDim)
	case c == nil:
		return toneCell("waiting", toneDim)
	case c.Status == theory.Lead && c.Score != nil:
		return toneCell("lead "+strconv.FormatFloat(*c.Score, 'f', 2, 64), toneGood)
	case c.Status == theory.Lead:
		return toneCell("lead", toneGood)
	case c.Status == theory.Dropped:
		return toneCell("dropped: "+c.Reason, toneDim)
	}
	return toneCell(fmt.Sprintf("failed (%d of %d)", c.Attempt, theory.MaxCheckAttempts), toneBad)
}

// returnText writes a decimal return as a signed percentage.
func returnText(s string) string {
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return trimDecimal(s)
	}
	return percent(v * 100)
}

// sessionsText counts sessions exactly; a check's windows are read to the day.
func sessionsText(n int) string {
	if n == 1 {
		return "1 session"
	}
	return strconv.Itoa(n) + " sessions"
}

func sharpeText(v *float64) string {
	if v == nil {
		return "no Sharpe"
	}
	return "Sharpe " + strconv.FormatFloat(*v, 'f', 3, 64)
}

// runLine sums up one engine run of a check.
func runLine(r theory.Run) string {
	name := r.Role
	if r.Change != "" {
		name += " (" + r.Change + ")"
	}
	if r.Skipped != "" {
		return name + ": skipped, " + r.Skipped
	}
	text := fmt.Sprintf("%s: %s net over %s, %s, %s, %d of them in cash", name, returnText(r.NetReturn), sessionsText(r.Sessions), sharpeText(r.Sharpe), plural(r.Fills, "fill"), r.CashDays)
	if v, err := strconv.ParseFloat(r.MaxDrawdown, 64); err == nil {
		text += fmt.Sprintf(", worst drawdown %.2f%%", v*100)
	}
	return text + ", " + trimDecimal(r.SlippageBps) + " bps slippage"
}

func periodLine(name string, p theory.Period) string {
	if p.Sessions == 0 {
		return name + ": no sessions"
	}
	text := fmt.Sprintf("%s, %s to %s: %s net over %s, %s", name, p.From, p.To, returnText(p.NetReturn), sessionsText(p.Sessions), sharpeText(p.Sharpe))
	if p.Unavailable != "" {
		text += " (" + p.Unavailable + ")"
	}
	return text
}

// theoryCheckText is what a theory's HISTORY CHECK says, before it is laid
// out. A theory with no check to show has only a Note.
type theoryCheckText struct {
	Note    string      `json:"note,omitempty"`
	Facts   [][2]string `json:"facts,omitempty"`
	Results bool        `json:"results"`
	Runs    []string    `json:"runs,omitempty"`
	Years   []string    `json:"years,omitempty"`
	Scores  []string    `json:"scores,omitempty"`
}

// theoryCheckNote ends the history check of a theory that was checked.
const theoryCheckNote = "A lead passed a filter on history and nothing more. The check is not evidence and cannot place an order, size a position or start a trial."

// theoryCheckParts words a theory's latest history check.
func theoryCheckParts(t theory.Theory, c *theory.Check) theoryCheckText {
	switch {
	case t.Status == theory.Dropped:
		return theoryCheckText{Note: "Not checked: the theory was dropped before the check."}
	case c == nil:
		return theoryCheckText{Note: "Waiting. The service checks one kept theory at a time when it runs with --theory-check."}
	}
	status := c.Status
	if c.Score != nil {
		status += ", score " + strconv.FormatFloat(*c.Score, 'f', 3, 64)
	}
	in := c.Inputs
	facts := [][2]string{{"Outcome", status}, {"Why", c.Reason}, {"Attempt", fmt.Sprintf("%d of %d", c.Attempt, theory.MaxCheckAttempts)}, {"Checked", c.CheckedAt.Format("2006-01-02 15:04 MST")}}
	if in.From != "" {
		facts = append(facts, [2]string{"Window", fmt.Sprintf("%s to %s, %s after a %d-session warm-up", in.From, in.To, sessionsText(in.Sessions), in.Warmup)})
	}
	budget := "$" + trimDecimal(in.Cash) + ", " + in.Account + " account"
	if in.Unlevered {
		budget += ", buys limited to settled cash"
	}
	facts = append(facts, [2]string{"Budget", budget}, [2]string{"Cutoff", in.CutoffNote})
	if in.BarRule != "" {
		facts = append(facts, [2]string{"Bars", in.BarRule}, [2]string{"Actions", fmt.Sprintf("%d splits and %d dividends; %s", in.Splits, in.Dividends, in.ActionRule)})
	}
	if in.DataSHA256 != "" {
		facts = append(facts, [2]string{"Data", in.DataSHA256})
	}
	if len(in.Trials) > 0 {
		facts = append(facts, [2]string{"Trials", strings.Join(in.Trials, ", ")})
	}
	out := theoryCheckText{Facts: facts}
	if r := c.Results; r != nil {
		out.Results = true
		for _, run := range append([]theory.Run{r.Base, r.Stress}, r.Neighbours...) {
			if run.Role != "" {
				out.Runs = append(out.Runs, runLine(run))
			}
		}
		for _, y := range r.Years {
			out.Years = append(out.Years, fmt.Sprintf("%d  %s over %s", y.Year, returnText(y.NetReturn), sessionsText(y.Sessions)))
		}
		for _, p := range []struct {
			name string
			p    theory.Period
		}{{"Whole window", r.Whole}, {"Before the cutoff", r.BeforeCutoff}, {"After the cutoff", r.AfterCutoff}} {
			out.Scores = append(out.Scores, periodLine(p.name, p.p))
		}
		d := r.Deflated
		value := "unavailable"
		if d.Value != nil {
			value = strconv.FormatFloat(*d.Value, 'f', 3, 64)
		}
		text := fmt.Sprintf("Deflated Sharpe %s, from %s checked and a spread of %s", value, theoryCount(int(d.Theories)), strconv.FormatFloat(d.TrialSharpeSD, 'f', 3, 64))
		if d.Unavailable != "" {
			text += " (" + d.Unavailable + ")"
		}
		out.Scores = append(out.Scores, text)
	}
	return out
}

// theoryCheckLines draws a theory's latest history check.
func theoryCheckLines(t theory.Theory, c *theory.Check, width int) []string {
	out := []string{"", "HISTORY CHECK"}
	p := theoryCheckParts(t, c)
	if p.Note != "" {
		return append(out, wrapText(p.Note, width)...)
	}
	out = append(out, factLines(p.Facts, width)...)
	if p.Results {
		out = append(out, "", "RUNS")
		for _, line := range p.Runs {
			out = append(out, wrapText(line, width)...)
		}
		if len(p.Years) > 0 {
			out = append(out, "", "BASE RUN BY YEAR")
			out = append(out, p.Years...)
		}
		out = append(out, "", "SCORES")
		for _, line := range p.Scores {
			out = append(out, wrapText(line, width)...)
		}
	}
	return append(append(out, ""), paragraph(toneDim, theoryCheckNote, width)...)
}
