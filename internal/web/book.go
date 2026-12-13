package web

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/account"
	"git.subcult.tv/subculture-collective/mantik/internal/bookaction"
)

// The owner's actions on a paper book, as the terminal app's Portfolio › Paper
// book keys p, u, x, c and d take them. GET /api/book-actions says what each
// one can act on now; POST /api/jobs with kind "book" runs one through
// mantik book. internal/bookaction builds the terms, their words and the
// command for both apps, so the two cannot disagree on the confirmation pin.
//
// The browser sends only what the owner chose: the book, the version it was
// shown, the action, a strategy, or a deposit's time and receipt. The server
// reads the book itself and builds the terms. The first request answers 409
// with the terms and their pin; the confirmed request sends the action ID and
// pin back, and the server runs mantik book only when the book is still at
// that version and the terms it builds again have that pin. The service
// refuses a stale version too.

// bookID is a paper book's ID, as mantik book takes it.
var bookID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)

// BookRequest is an owner action on a paper book, for JobRequest's kind
// "book". The server builds its terms; the browser never sends them.
type BookRequest struct {
	// Book is the paper book's ID.
	Book string `json:"book,omitempty"`
	// Version is the book's version the owner decided on, from GET
	// /api/book-actions.
	Version *int64 `json:"version,omitempty"`
	// Action is pause_strategy, resume_strategy, retire_strategy,
	// owner_clear_halt or deposit.
	Action string `json:"action,omitempty"`
	// Strategy is the strategy a pause, resume or retire changes.
	Strategy string `json:"strategy,omitempty"`
	// ReceivedAt and Receipt are a deposit's, as typed: when the money
	// arrived, in RFC 3339, and the receipt's reference.
	ReceivedAt string `json:"received_at,omitempty"`
	Receipt    string `json:"receipt,omitempty"`
	// ActionID and Pin are what the 409 answer gave. Only the confirmed
	// request sends them.
	ActionID string `json:"action_id,omitempty"`
	Pin      string `json:"pin,omitempty"`
}

// BookActions is what GET /api/book-actions answers: the book's version as
// read, and what each owner action can act on in it now.
type BookActions struct {
	Book    string `json:"book"`
	Version int64  `json:"version"`
	// Actions are keyed by action, as mantik book --action names them.
	Actions map[string]BookOffer `json:"actions"`
}

// BookOffer is what one action can do on the book now.
type BookOffer struct {
	// Title and Intro are its form's, in the terminal app's words, for the
	// actions that ask with a form: pause, resume, retire and deposit.
	Title string `json:"title,omitempty"`
	Intro string `json:"intro,omitempty"`
	// Strategies are the strategies a pause, resume or retire can change.
	Strategies []string `json:"strategies,omitempty"`
	// Nothing says why the action has nothing to act on, such as "The book
	// is not halted."
	Nothing string `json:"nothing,omitempty"`
	// Error says why it cannot be offered, such as a deposit schedule that
	// cannot be read.
	Error string `json:"error,omitempty"`
}

// readBook reads a paper book from the service with the service token.
func (s *Server) readBook(ctx context.Context, id string) (account.OwnerBookView, error) {
	var v account.OwnerBookView
	if err := (serviceReader{s: s}).Get(ctx, "/v1/capped-books/"+id+"/owner-view", &v, 0); err != nil {
		return v, err
	}
	if v.Config.ID != id {
		return v, &serviceError{text: "The Mantik service answered with another paper book."}
	}
	return v, nil
}

// bookActions serves GET /api/book-actions?book=<id>.
func (s *Server) bookActions() http.Handler {
	return readOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("book")
		if !bookID.MatchString(id) {
			writeJSON(w, http.StatusBadRequest, "name a paper book", "bad_book")
			return
		}
		v, err := s.readBook(r.Context(), id)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, err.Error(), "book_unreadable")
			return
		}
		out := BookActions{Book: id, Version: v.Version, Actions: map[string]BookOffer{}}
		for _, action := range bookaction.Actions {
			out.Actions[action] = offer(v, action, s.cfg.Now())
		}
		writeData(w, s, out)
	}))
}

func offer(v account.OwnerBookView, action string, now time.Time) BookOffer {
	var o BookOffer
	var err error
	switch {
	case bookaction.OnStrategy(action):
		o.Title, o.Intro = bookaction.Title(action), bookaction.Warning(action)
		o.Strategies, err = bookaction.Strategies(v, action)
	case action == bookaction.ClearHalt:
		err = bookaction.Halted(v)
	case action == bookaction.Deposit:
		var due account.BookCommand
		o.Title = bookaction.DepositTitle
		if due, err = bookaction.DueDeposit(v, now); err == nil {
			o.Intro = bookaction.DueLine(due)
		}
	}
	var nothing bookaction.Nothing
	switch {
	case errors.As(err, &nothing):
		o.Nothing = err.Error()
	case err != nil:
		o.Error = err.Error()
	}
	return o
}

// conflict is a refusal because the book changed after the owner saw it.
func conflict(code, message string) error { return refusal{message, code, http.StatusConflict} }

// madeHere reports whether id is an action ID this server gives for action:
// web-<action>-<UTC time>.
func madeHere(action, id string) bool {
	i := strings.LastIndexByte(id, '-')
	if i < 0 {
		return false
	}
	at, err := time.Parse("20060102t150405", id[i+1:])
	return err == nil && bookaction.ActionID("web", action, at) == id
}

// bookArgv checks a book action against the book as the service has it now
// and builds the mantik book run that sends it. Without Confirmed it answers
// needsYes with the terms; with it, it runs them only when the book is at the
// same version and the terms have the pin the owner was shown.
func (s *Server) bookArgv(ctx context.Context, req JobRequest) (title string, env, argv []string, err error) {
	b := req.BookRequest
	switch {
	case req.Title != "":
		return "", nil, nil, refuse("not_allowed", "a book action is named by the server")
	case !bookID.MatchString(b.Book):
		return "", nil, nil, refuse("bad_book", "name a paper book")
	case b.Version == nil:
		return "", nil, nil, refuse("bad_terms", "send the version of the book you were shown")
	case !slices.Contains(bookaction.Actions, b.Action):
		return "", nil, nil, refuse("not_allowed", "mantik web does not take that book action")
	case req.Confirmed != (b.ActionID != "") || req.Confirmed != (b.Pin != ""):
		return "", nil, nil, refuse("bad_terms", "only a confirmed book action sends back the action ID and pin it was shown")
	}
	r := bookaction.Request{Action: b.Action, Strategy: b.Strategy}
	if b.Action == bookaction.Deposit {
		if r.ReceivedAt, err = bookaction.ReadDeposit(b.ReceivedAt, b.Receipt); err != nil {
			return "", nil, nil, refuse("bad_terms", err.Error())
		}
		r.Receipt = b.Receipt
	} else if b.ReceivedAt != "" || b.Receipt != "" {
		return "", nil, nil, refuse("bad_terms", "only a deposit has a receipt")
	}
	v, err := s.readBook(ctx, b.Book)
	if err != nil {
		return "", nil, nil, refusal{err.Error(), "book_unreadable", http.StatusBadGateway}
	}
	if v.Version != *b.Version {
		return "", nil, nil, conflict("book_changed", fmt.Sprintf("Paper book %s changed after you saw it: it is now after change %d, not %d. Nothing was recorded.", b.Book, v.Version, *b.Version))
	}
	now := s.cfg.Now()
	id := b.ActionID
	switch {
	case id == "" && b.Action == bookaction.Deposit:
		due, err := bookaction.DueDeposit(v, now)
		if err != nil {
			return "", nil, nil, refuse("bad_terms", err.Error())
		}
		id = due.ID
	case id == "":
		id = bookaction.ActionID("web", b.Action, now)
	case b.Action != bookaction.Deposit && !madeHere(b.Action, id):
		return "", nil, nil, refuse("bad_terms", "that action ID was not given by mantik web")
	}
	t, err := bookaction.Build(v, r, id, now)
	if err != nil {
		return "", nil, nil, refuse("bad_terms", err.Error())
	}
	if !req.Confirmed {
		return "", nil, nil, needsYes{Confirmation{Error: t.Warning, Code: "confirm_required", Title: t.Title + "?", Warning: t.Warning, Terms: t.Note(), ActionID: t.ID, Pin: t.Action.Confirmation}}
	}
	if b.Pin != t.Action.Confirmation {
		return "", nil, nil, conflict("terms_changed", "The terms changed after you saw them. Nothing was recorded.")
	}
	// mantik book reads the token from its environment, as it does when the
	// terminal app starts it; it never goes into the arguments.
	if s.cfg.Token != "" {
		env = []string{"MANTIK_API_TOKEN=" + s.cfg.Token}
	}
	origin := (&url.URL{Scheme: s.cfg.Service.Scheme, Host: s.cfg.Service.Host}).String()
	return t.Title, env, append([]string{s.cfg.Binary}, t.Args(origin)...), nil
}
