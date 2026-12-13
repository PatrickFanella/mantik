// Package bookaction holds what the terminal app and mantik web share about
// the owner's actions on a paper book: which strategies each action can
// change, the terms each one builds, the words they are confirmed with and
// the mantik book command that sends them. Both apps build the terms here, so
// they cannot disagree on the terms or their confirmation pin.
package bookaction

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
)

// The actions, as mantik book --action names them.
const (
	Pause     = "pause_strategy"
	Resume    = "resume_strategy"
	Retire    = "retire_strategy"
	ClearHalt = "owner_clear_halt"
	Deposit   = "deposit"
)

// Actions lists them in the order of the terminal app's keys: p, u, x, c, d.
var Actions = []string{Pause, Resume, Retire, ClearHalt, Deposit}

// DepositTitle names a deposit's form, its question and its run.
const DepositTitle = "Record a $500 deposit"

// onStrategy describes an action on one strategy: its form's title, its
// warning, what a changed strategy has become, and which strategies it can
// change. The rules are the terminal app's.
var onStrategy = map[string]struct {
	title, warning, done string
	fits                 func(account.OwnerSleeveView) bool
}{
	Pause:  {"Pause a strategy", "A paused strategy opens no new position. You can resume it.", "paused", func(s account.OwnerSleeveView) bool { return !s.Paused && !s.Retired }},
	Resume: {"Resume a strategy", "The strategy may open new positions again.", "resumed", func(s account.OwnerSleeveView) bool { return s.Paused && !s.Retired }},
	Retire: {"Retire a strategy", "This is permanent. A retired strategy can never trade in this book again.", "retired", func(s account.OwnerSleeveView) bool { return !s.Retired }},
}

// Nothing is an action with nothing to act on, such as clearing the halt of a
// book that is not halted. The apps say it as news, not as an error.
type Nothing string

func (n Nothing) Error() string { return string(n) }

// OnStrategy reports whether action changes one strategy: pause, resume or
// retire.
func OnStrategy(action string) bool {
	_, ok := onStrategy[action]
	return ok
}

// Title is the title of the form an action on a strategy asks with, such as
// "Pause a strategy".
func Title(action string) string { return onStrategy[action].title }

// Warning is what an action on a strategy says it changes.
func Warning(action string) string { return onStrategy[action].warning }

// Strategies lists the strategies of v that action can change, in the book's
// order. It is Nothing when there are none.
func Strategies(v account.OwnerBookView, action string) ([]string, error) {
	a, ok := onStrategy[action]
	if !ok {
		return nil, errors.New("unsupported owner action")
	}
	var ids []string
	for _, s := range v.Sleeves {
		if a.fits(s) {
			ids = append(ids, s.Sleeve.StrategyID)
		}
	}
	if len(ids) == 0 {
		return nil, Nothing("No strategy in this book can be " + a.done + ".")
	}
	return ids, nil
}

// Halted is Nothing when v is not halted, so there is no halt to clear.
func Halted(v account.OwnerBookView) error {
	if !v.Halted {
		return Nothing("The book is not halted.")
	}
	return nil
}

// DueDeposit is the first deposit v waits for the owner to record at now. It
// is Nothing when v adds its own deposits or none is due.
func DueDeposit(v account.OwnerBookView, now time.Time) (account.BookCommand, error) {
	if v.Config.FundingMode != account.OwnerReceipts {
		return account.BookCommand{}, Nothing("This book adds its own scheduled deposits; there is nothing to record.")
	}
	due, err := v.Config.DueDeposits(now)
	if err != nil {
		return account.BookCommand{}, err
	}
	due = slices.DeleteFunc(due, func(d account.BookCommand) bool {
		return slices.ContainsFunc(v.Deposits, func(have account.BookCommand) bool { return have.ID == d.ID })
	})
	if len(due) == 0 {
		return account.BookCommand{}, Nothing("No deposit is due.")
	}
	return due[0], nil
}

// DueLine is the line a deposit's form starts with: the deposit it records.
func DueLine(due account.BookCommand) string {
	return "For the deposit due on " + due.EffectiveAt.Local().Format("2 Jan 2006") + "."
}

// ReadDeposit reads a deposit form's fields as the owner typed them: when the
// money arrived, in RFC 3339, and the receipt's reference.
func ReadDeposit(receivedAt, receipt string) (time.Time, error) {
	at, err := time.Parse(time.RFC3339, receivedAt)
	if err != nil {
		return time.Time{}, errors.New("write the time like 2026-12-11T15:04:05Z")
	}
	if receipt == "" {
		return time.Time{}, errors.New("name the receipt")
	}
	return at, nil
}

// ActionID names an action an app decided on at now, such as
// tui-pause-strategy-20261211t150405. A deposit's ID is the due deposit's
// instead.
func ActionID(app, action string, now time.Time) string {
	return app + "-" + strings.ReplaceAll(action, "_", "-") + "-" + now.UTC().Format("20060102t150405")
}

// Request is what the owner chose: an action and what it acts on.
type Request struct {
	Action string
	// Strategy is the strategy a pause, resume or retire changes.
	Strategy string
	// ReceivedAt and Receipt are a deposit's: when the money arrived and the
	// receipt's reference, from ReadDeposit.
	ReceivedAt time.Time
	Receipt    string
}

// Terms are an owner action ready to be confirmed and sent.
type Terms struct {
	Book string
	// ID is the action's ID.
	ID string
	// Action holds the terms with their confirmation pin.
	Action account.OwnerBookAction
	// Title names the action, such as "Pause a strategy spy-hold". The
	// question is Title with a question mark, and the run is called Title.
	Title string
	// Warning says what the action changes.
	Warning string
}

// Build makes the terms of r on book v as v was read, under action ID id at
// now. It refuses what the terminal app would not offer: a strategy the
// action cannot change, a halt clear on a book that is not halted, or a
// deposit other than the one due. Then it checks the terms as the service
// will (OwnerBookAction.Validate).
func Build(v account.OwnerBookView, r Request, id string, now time.Time) (Terms, error) {
	t := Terms{Book: v.Config.ID, ID: id, Action: account.OwnerBookAction{ExpectedVersion: v.Version, Action: r.Action}}
	if r.Strategy != "" && !OnStrategy(r.Action) {
		return Terms{}, errors.New("only a pause, resume or retire names a strategy")
	}
	if (r.Receipt != "" || !r.ReceivedAt.IsZero()) && r.Action != Deposit {
		return Terms{}, errors.New("only a deposit has a receipt")
	}
	switch {
	case OnStrategy(r.Action):
		ids, err := Strategies(v, r.Action)
		if err != nil {
			return Terms{}, err
		}
		a := onStrategy[r.Action]
		if !slices.Contains(ids, r.Strategy) {
			return Terms{}, errors.New("that strategy cannot be " + a.done + " in this book")
		}
		t.Action.StrategyID = r.Strategy
		t.Title, t.Warning = a.title+" "+r.Strategy, a.warning
	case r.Action == ClearHalt:
		if err := Halted(v); err != nil {
			return Terms{}, err
		}
		t.Title, t.Warning = "Clear the halt", "Trading may start again. Find out why it halted first."
	case r.Action == Deposit:
		due, err := DueDeposit(v, now)
		if err != nil {
			return Terms{}, err
		}
		if id != due.ID {
			return Terms{}, errors.New("that is not the deposit that is due")
		}
		if r.Receipt == "" || r.ReceivedAt.IsZero() {
			return Terms{}, errors.New("a deposit needs the time the money arrived and its receipt")
		}
		t.Action.Amount, t.Action.Source, t.Action.EffectiveAt = "500", r.Receipt, r.ReceivedAt.UTC()
		t.Title, t.Warning = DepositTitle, "Received "+r.ReceivedAt.Local().Format("2 Jan 2006 15:04")+", "+r.Receipt+"."
	default:
		return Terms{}, errors.New("unsupported owner action")
	}
	t.Action.Confirmation = t.Action.ConfirmationPin(t.Book, id)
	if err := t.Action.Validate(t.Book, id); err != nil {
		return Terms{}, err
	}
	return t, nil
}

// Note is the line under the warning that names the book and the change the
// action was decided on.
func (t Terms) Note() string {
	return "Paper book " + t.Book + ", after change " + strconv.FormatInt(t.Action.ExpectedVersion, 10) + ". Nothing is recorded if the book changes first."
}

// Args are the arguments of the mantik book command that sends the terms to
// the service at base.
func (t Terms) Args(base string) []string {
	a := t.Action
	args := []string{"book", "--api-url", base, "--id", t.Book, "--action", a.Action, "--action-id", t.ID, "--expected-version", strconv.FormatInt(a.ExpectedVersion, 10), "--confirm", a.Confirmation}
	for _, f := range [][2]string{{"--strategy-id", a.StrategyID}, {"--amount", a.Amount}, {"--source", a.Source}} {
		if f[1] != "" {
			args = append(args, f[0], f[1])
		}
	}
	if !a.EffectiveAt.IsZero() {
		args = append(args, "--effective-at", a.EffectiveAt.Format(time.RFC3339Nano))
	}
	return args
}
