package bookaction

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
	"git.subcult.tv/subculture-collective/mantik/internal/allocation"
)

var now = time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)

func sleeve(id string, paused, retired bool) account.OwnerSleeveView {
	return account.OwnerSleeveView{Sleeve: allocation.Sleeve{StrategyID: id}, Paused: paused, Retired: retired}
}

// book is a book of three strategies: one active, one paused, one retired.
// Its owner records the deposits, the first of which was due on Friday 4
// December 2026.
func book() account.OwnerBookView {
	return account.OwnerBookView{
		Config:  account.CappedConfig{ID: "book-1", BrokerAccountID: "paper-1", Type: account.Cash, OpenedAt: time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC), OpeningCash: "2000", DepositAmount: "500", EveryWeeks: 2, FundingMode: account.OwnerReceipts},
		Version: 7,
		Sleeves: []account.OwnerSleeveView{sleeve("active", false, false), sleeve("paused", true, false), sleeve("retired", true, true)},
	}
}

func nothing(t *testing.T, err error, want string) {
	t.Helper()
	var n Nothing
	if !errors.As(err, &n) || err.Error() != want {
		t.Errorf("got %v, want Nothing(%q)", err, want)
	}
}

func TestStrategiesFollowTheTerminalAppsRules(t *testing.T) {
	v := book()
	for action, want := range map[string][]string{Pause: {"active"}, Resume: {"paused"}, Retire: {"active", "paused"}} {
		got, err := Strategies(v, action)
		if err != nil || !slices.Equal(got, want) {
			t.Errorf("%s: %v %v, want %v", action, got, err, want)
		}
	}
	v.Sleeves = []account.OwnerSleeveView{sleeve("retired", false, true)}
	_, err := Strategies(v, Pause)
	nothing(t, err, "No strategy in this book can be paused.")
	_, err = Strategies(v, Resume)
	nothing(t, err, "No strategy in this book can be resumed.")
	_, err = Strategies(v, Retire)
	nothing(t, err, "No strategy in this book can be retired.")
	if _, err := Strategies(v, Deposit); err == nil {
		t.Error("a deposit was taken for an action on a strategy")
	}
}

func TestBuildMakesTheTermsBothAppsSend(t *testing.T) {
	v := book()
	id := ActionID("web", Pause, now)
	if id != "web-pause-strategy-20261212t120000" {
		t.Errorf("action ID %q", id)
	}
	got, err := Build(v, Request{Action: Pause, Strategy: "active"}, id, now)
	if err != nil {
		t.Fatal(err)
	}
	want := account.OwnerBookAction{ExpectedVersion: 7, Action: Pause, StrategyID: "active"}
	want.Confirmation = want.ConfirmationPin("book-1", id)
	if got.Action != want || got.Book != "book-1" || got.ID != id {
		t.Errorf("terms %+v, want %+v", got, want)
	}
	if got.Title != "Pause a strategy active" || got.Warning != "A paused strategy opens no new position. You can resume it." {
		t.Errorf("%q %q", got.Title, got.Warning)
	}
	if got.Note() != "Paper book book-1, after change 7. Nothing is recorded if the book changes first." {
		t.Errorf("note %q", got.Note())
	}
	args := strings.Join(got.Args("http://127.0.0.1:40880"), " ")
	if args != "book --api-url http://127.0.0.1:40880 --id book-1 --action pause_strategy --action-id "+id+" --expected-version 7 --confirm "+want.Confirmation+" --strategy-id active" {
		t.Errorf("args %q", args)
	}
	again, err := Build(v, Request{Action: Pause, Strategy: "active"}, id, now.Add(time.Minute))
	if err != nil || again != got {
		t.Errorf("the same request built different terms: %+v %v", again, err)
	}
	v.Version = 8
	if changed, _ := Build(v, Request{Action: Pause, Strategy: "active"}, id, now); changed.Action.Confirmation == got.Action.Confirmation {
		t.Error("a later version kept the pin")
	}

	retire, err := Build(book(), Request{Action: Retire, Strategy: "paused"}, ActionID("tui", Retire, now), now)
	if err != nil || retire.Title != "Retire a strategy paused" || !strings.HasPrefix(retire.Warning, "This is permanent.") {
		t.Errorf("%+v %v", retire, err)
	}
	if resume, err := Build(book(), Request{Action: Resume, Strategy: "paused"}, ActionID("tui", Resume, now), now); err != nil || resume.Warning != "The strategy may open new positions again." {
		t.Errorf("%+v %v", resume, err)
	}
}

func TestBuildRefusesWhatTheTerminalAppWouldNotOffer(t *testing.T) {
	id := ActionID("web", Pause, now)
	for name, r := range map[string]Request{
		"a paused strategy":       {Action: Pause, Strategy: "paused"},
		"a retired strategy":      {Action: Retire, Strategy: "retired"},
		"an active strategy":      {Action: Resume, Strategy: "active"},
		"an unknown strategy":     {Action: Pause, Strategy: "other"},
		"no strategy":             {Action: Pause},
		"a strategy on a clear":   {Action: ClearHalt, Strategy: "active"},
		"a receipt on a pause":    {Action: Pause, Strategy: "active", Receipt: "bank 1"},
		"an unknown action":       {Action: "kill"},
		"a deposit with no proof": {Action: Deposit},
	} {
		if _, err := Build(book(), r, id, now); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	if _, err := Build(book(), Request{Action: Pause, Strategy: "active"}, "has spaces", now); err == nil {
		t.Error("a bad action ID was accepted")
	}
	_, err := Build(book(), Request{Action: ClearHalt}, ActionID("web", ClearHalt, now), now)
	nothing(t, err, "The book is not halted.")
	v := book()
	v.Halted = true
	clear, err := Build(v, Request{Action: ClearHalt}, ActionID("web", ClearHalt, now), now)
	if err != nil || clear.Title != "Clear the halt" || clear.Warning != "Trading may start again. Find out why it halted first." || clear.Action.StrategyID != "" {
		t.Errorf("%+v %v", clear, err)
	}
}

func TestDeposits(t *testing.T) {
	v := book()
	due, err := DueDeposit(v, now)
	if err != nil || due.ID != "deposit-2026-12-04" {
		t.Fatalf("due %+v %v", due, err)
	}
	if !strings.HasPrefix(DueLine(due), "For the deposit due on ") || !strings.Contains(DueLine(due), "Dec 2026") {
		t.Errorf("%q", DueLine(due))
	}
	if _, err := ReadDeposit("12 December", "bank 1"); err == nil || err.Error() != "write the time like 2026-12-11T15:04:05Z" {
		t.Error(err)
	}
	if _, err := ReadDeposit("2026-12-11T15:04:05Z", ""); err == nil || err.Error() != "name the receipt" {
		t.Error(err)
	}
	at, err := ReadDeposit("2026-12-11T09:04:05-06:00", "bank 1")
	if err != nil {
		t.Fatal(err)
	}
	got, err := Build(v, Request{Action: Deposit, ReceivedAt: at, Receipt: "bank 1"}, due.ID, now)
	if err != nil {
		t.Fatal(err)
	}
	if got.Title != DepositTitle || got.Action.Amount != "500" || got.Action.Source != "bank 1" || !got.Action.EffectiveAt.Equal(at) || got.Action.EffectiveAt.Location() != time.UTC {
		t.Errorf("%+v", got)
	}
	if want := "Received " + at.Local().Format("2 Jan 2006 15:04") + ", bank 1."; got.Warning != want {
		t.Errorf("%q, want %q", got.Warning, want)
	}
	if !strings.HasSuffix(strings.Join(got.Args("http://x"), " "), "--amount 500 --source bank 1 --effective-at 2026-12-11T15:04:05Z") {
		t.Errorf("%q", got.Args("http://x"))
	}
	if _, err := Build(v, Request{Action: Deposit, ReceivedAt: at, Receipt: "bank 1"}, "deposit-2026-12-18", now); err == nil {
		t.Error("a deposit that is not due was accepted")
	}
	if _, err := Build(v, Request{Action: Deposit, ReceivedAt: at, Receipt: " bank 1"}, due.ID, now); err == nil {
		t.Error("a receipt with spaces around it was accepted")
	}

	v.Deposits = []account.BookCommand{{ID: "deposit-2026-12-04", Kind: "deposit"}}
	_, err = DueDeposit(v, now)
	nothing(t, err, "No deposit is due.")
	v.Config.FundingMode = account.SyntheticSchedule
	_, err = DueDeposit(v, now)
	nothing(t, err, "This book adds its own scheduled deposits; there is nothing to record.")
}
