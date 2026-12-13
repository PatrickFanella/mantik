package web

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/hostinfo"
	"git.subcult.tv/subculture-collective/mantik/internal/words"
)

// The run kinds "investigate", "research" and "daily-brief" start the three
// runs of Runs › Start a run that need what only the server knows: where the
// service is, which private directory holds the notes and briefs, and which
// paper book there is. The terminal app builds the same arguments from its own
// settings (askInvestigateAbout and tuiRuns in internal/cli/tui_actions.go).
// The browser gives the stock, the question and the writer; everything else
// comes from the server's configuration.

// noPaperBook is the code of the answer to a daily brief when the service has
// no paper book, which the terminal app says as "There is no paper book yet."
const noPaperBook = "no_book"

var (
	investigateWriters = []string{"claude", "codex", "none"}
	// briefBookID is what `mantik daily-brief` accepts as a book (briefBookID
	// in internal/cli).
	briefBookID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)
)

// maxQuestion is the longest question an investigation takes, in bytes, as in
// the terminal app and `mantik investigate`.
const maxQuestion = 500

// serviceArg is the service's address as the commands take it.
func (s *Server) serviceArg() string { return strings.TrimRight(s.cfg.Service.String(), "/") }

// runArgv builds one of the three runs. It is called only for their kinds.
func (s *Server) runArgv(ctx context.Context, req JobRequest) (title string, argv []string, err error) {
	if req.Command != "" || req.Arguments != "" || req.Settings != "" || req.Confirmed || req.Verb != "" || req.Unit != "" {
		return "", nil, refuse("not_allowed", req.Kind+" takes no command, arguments, settings, verb or unit")
	}
	if s.cfg.StateDir == "" {
		return "", nil, refuse("not_allowed", "this mantik web has no private directory to keep the result in")
	}
	title = words.Plain(req.Title)
	binary := s.cfg.Binary
	switch req.Kind {
	case "investigate":
		symbol := strings.ToUpper(strings.TrimSpace(req.Symbol))
		if !hostinfo.StockSymbol.MatchString(symbol) {
			return "", nil, refuse("bad_symbol", "type one stock symbol, for example AAPL")
		}
		if len(req.Question) > maxQuestion {
			return "", nil, refuse("bad_question", "the question is too long")
		}
		writer := req.Writer
		if writer == "" {
			writer = "claude"
		}
		if !slices.Contains(investigateWriters, writer) {
			return "", nil, refuse("bad_writer", "the write-up is by claude, codex or none")
		}
		argv = []string{binary, "investigate", symbol, "--api-url", s.serviceArg(), "--writer", writer, "--dir", filepath.Join(s.cfg.StateDir, "investigations")}
		if question := words.Plain(req.Question); question != "" {
			argv = append(argv, "--question", question)
		}
		if title == "" {
			title = "Investigating " + symbol
		}
	case "research":
		argv = []string{binary, "research", "--api-url", s.serviceArg(), "--dir", s.cfg.StateDir}
		if title == "" {
			title = "Researching what is due"
		}
	case "daily-brief":
		book, err := s.paperBook(ctx)
		if err != nil {
			return "", nil, err
		}
		day := s.cfg.Now()
		if zone, err := time.LoadLocation("America/New_York"); err == nil {
			day = day.In(zone)
		}
		outbox := filepath.Join(s.cfg.StateDir, "briefs")
		if err := os.MkdirAll(outbox, 0o700); err != nil {
			s.cfg.Log.Warn("the briefs directory cannot be made", "error", err)
			return "", nil, refuse("internal", "Mantik's private directory cannot be created")
		}
		argv = []string{binary, "daily-brief", "--url", s.serviceArg(), "--book", book, "--date", day.Format(time.DateOnly), "--outbox", outbox}
		if title == "" {
			title = "Writing today's brief"
		}
	}
	return title, argv, nil
}

// paperBook is the book the daily brief is for: the first paper book the
// service lists, which the terminal app's Home shows until the owner picks
// another. Without one it refuses with noPaperBook.
func (s *Server) paperBook(ctx context.Context) (string, error) {
	var records struct {
		Books []struct {
			ID string `json:"id"`
		} `json:"books"`
	}
	if err := (serviceReader{s, s.cfg.Host}).Get(ctx, "/v1/trading-records", &records, 0); err != nil {
		return "", err
	}
	if len(records.Books) == 0 {
		return "", refuse(noPaperBook, "There is no paper book yet.")
	}
	book := records.Books[0].ID
	if !briefBookID.MatchString(book) {
		return "", errors.New("the service names a paper book that a brief cannot be written for")
	}
	return book, nil
}
