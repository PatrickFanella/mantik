package hostinfo

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/model"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/theory"
)

// Every reader here takes the private state directory, or a file, as a
// parameter. A missing file or directory is empty, not an error.

// StockSymbol matches a stock symbol the private files may hold.
var StockSymbol = regexp.MustCompile(`^[A-Z][A-Z0-9.]{0,15}$`)

// --- watchlist ---------------------------------------------------------------

const watchlistFile = "watchlist.json"

// Watchlist reads the stocks the reader added, kept in dir/watchlist.json.
// Entries that are not stock symbols are left out.
func Watchlist(dir string) ([]string, error) {
	raw, err := os.ReadFile(filepath.Join(dir, watchlistFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	var out []string
	if err != nil || json.Unmarshal(raw, &out) != nil {
		return nil, errors.New("cannot read the watchlist file")
	}
	return slices.DeleteFunc(out, func(s string) bool { return !StockSymbol.MatchString(s) }), nil
}

// ToggleWatch adds a stock to the watchlist, or removes it, and says which.
func ToggleWatch(dir, symbol string) (added bool, err error) {
	list, err := Watchlist(dir)
	if err != nil {
		return false, err
	}
	if slices.Contains(list, symbol) {
		list = slices.DeleteFunc(list, func(s string) bool { return s == symbol })
	} else {
		list, added = append(list, symbol), true
	}
	slices.Sort(list)
	raw, err := json.Marshal(list)
	if err != nil {
		return false, err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return false, errors.New("cannot create Mantik's private directory")
	}
	path := filepath.Join(dir, watchlistFile)
	if err := os.WriteFile(path+".new", append(raw, '\n'), 0o600); err != nil {
		return false, errors.New("cannot write the watchlist file")
	}
	return added, os.Rename(path+".new", path)
}

// --- investigations ----------------------------------------------------------

// InvestigationSchema names the file format of a saved investigation.
const InvestigationSchema = "mantik-stock-investigation-v1"

// Investigation is a private note about one stock. It is advisory research:
// Mantik never reads it back as evidence, and it cannot place an order.
type Investigation struct {
	Schema    string            `json:"schema"`
	Authority string            `json:"authority"`
	Symbol    string            `json:"symbol"`
	Name      string            `json:"name,omitempty"`
	Question  string            `json:"question,omitempty"`
	At        time.Time         `json:"at"`
	Evidence  []Evidence        `json:"evidence"`
	Missing   map[string]string `json:"missing,omitempty"`
	WriteUp   *WriteUp          `json:"write_up,omitempty"`
	// WriteUpFailure says why there is no write-up.
	WriteUpFailure string `json:"write_up_failure,omitempty"`
	// Theories is what the service recorded of the write-up's theories, and
	// TheoriesFailure why it recorded none.
	Theories        *theory.Summary `json:"theories,omitempty"`
	TheoriesFailure string          `json:"theories_failure,omitempty"`
	// TriedTheories are the lines the prompt gave about theories already
	// tried on the stock. They are a record, not evidence.
	TriedTheories []string `json:"tried_theories,omitempty"`
}

// Evidence is one numbered fact. Finding IDs refer to it.
type Evidence struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"` // price, news, event or post
	At     string `json:"at,omitempty"`
	Source string `json:"source"`
	Text   string `json:"text"`
	URL    string `json:"url,omitempty"`
}

// Finding is a statement of a write-up with the evidence it cites.
type Finding struct {
	Text     string   `json:"text"`
	Evidence []string `json:"evidence"`
}

// WriteUp is a model's reading of the numbered evidence.
type WriteUp struct {
	Provider     model.Provider `json:"provider"`
	Model        string         `json:"model,omitempty"`
	PromptSHA256 string         `json:"prompt_sha256"`
	Summary      string         `json:"summary"`
	Findings     []Finding      `json:"findings"`
	Risks        []Finding      `json:"risks"`
	Questions    []string       `json:"questions"`
	// Dropped counts statements left out because they cited no evidence.
	Dropped int `json:"dropped"`
	// Theories are the trading theories the model proposed, as written. The
	// service checks them; see Investigation.Theories.
	Theories []theory.Proposal `json:"theories,omitempty"`
	// UnreadTheories counts proposals that were not in the requested form.
	UnreadTheories int `json:"unread_theories,omitempty"`
}

var investigationFile = regexp.MustCompile(`^[0-9]{8}T[0-9]{6}Z-[A-Z][A-Z0-9.]{0,15}\.json$`)

// SaveInvestigation writes one investigation into dir and returns its path.
// It never replaces a file.
func SaveInvestigation(dir string, v Investigation) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", errors.New("cannot create the investigations directory")
	}
	raw, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return "", err
	}
	path := filepath.Join(dir, v.At.UTC().Format("20060102T150405Z")+"-"+v.Symbol+".json")
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", errors.New("cannot create the investigation file")
	}
	_, err = f.Write(append(raw, '\n'))
	return path, errors.Join(err, f.Close())
}

// NamedInvestigation is a saved investigation and the name of its file.
type NamedInvestigation struct {
	Name string
	Investigation
}

// ListInvestigations reads the newest saved investigations in dir with their
// file names, newest first, at most limit of them. A missing directory holds
// none.
func ListInvestigations(dir string, limit int) ([]NamedInvestigation, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, errors.New("cannot read the investigations directory")
	}
	out := []NamedInvestigation{}
	for _, e := range slices.Backward(entries) {
		if len(out) == limit {
			break
		}
		if !e.Type().IsRegular() || !investigationFile.MatchString(e.Name()) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dir, e.Name()))
		var v Investigation
		if err == nil && json.Unmarshal(raw, &v) == nil && v.Schema == InvestigationSchema {
			out = append(out, NamedInvestigation{e.Name(), v})
		}
	}
	return out, nil
}

// LoadInvestigations reads the newest saved investigations in dir, newest
// first, at most limit of them. A missing directory holds none.
func LoadInvestigations(dir string, limit int) ([]Investigation, error) {
	named, err := ListInvestigations(dir, limit)
	out := make([]Investigation, len(named))
	for i, n := range named {
		out[i] = n.Investigation
	}
	return out, err
}

// ErrBadName means a file name that is not the plain name of a file in its
// directory; ErrNotFound means there is no such file there, or it is not an
// ordinary file or not of the right kind.
var (
	ErrBadName  = errors.New("not the name of a file in this directory")
	ErrNotFound = errors.New("there is no such file")
)

// ReadInvestigation reads one saved investigation by its file name, such as
// 20261212T154400Z-NVDA.json, as ListInvestigations names it.
func ReadInvestigation(dir, name string) (Investigation, error) {
	var v Investigation
	if !investigationFile.MatchString(name) {
		return v, ErrBadName
	}
	raw, err := readFileIn(dir, name)
	if err != nil {
		return v, err
	}
	if json.Unmarshal(raw, &v) != nil || v.Schema != InvestigationSchema {
		return Investigation{}, ErrNotFound
	}
	return v, nil
}

// readFileIn reads the ordinary file name in dir. A name that is not one
// plain file name (empty, ".", "..", with a separator) is ErrBadName. The read
// cannot leave dir: a symbolic link out of it is ErrNotFound, as is anything
// that is not an ordinary file.
func readFileIn(dir, name string) ([]byte, error) {
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\\x00") || !filepath.IsLocal(name) {
		return nil, ErrBadName
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, ErrNotFound
	}
	defer func() { _ = root.Close() }()
	if info, err := root.Lstat(name); err != nil || !info.Mode().IsRegular() {
		return nil, ErrNotFound
	}
	f, err := root.Open(name)
	if err != nil {
		return nil, ErrNotFound
	}
	defer func() { _ = f.Close() }()
	raw, err := io.ReadAll(io.LimitReader(f, 32<<20))
	if err != nil {
		return nil, errors.New("cannot read the file")
	}
	return raw, nil
}

// --- daily briefs ------------------------------------------------------------

// BriefRequest is what a daily brief was asked for.
type BriefRequest struct {
	ServiceURL, BookID, Date string
	AsOf                     time.Time
	Benchmark                *service.BriefBenchmark
	NotificationURL          string
}

// BriefReceipt is a saved daily brief with the request and source it came from.
type BriefReceipt struct {
	Request BriefRequest
	Source  service.BriefSource
	Brief   service.DailyBrief
	SHA256  string
}

// NamedBrief is a saved daily brief and the name of its file.
type NamedBrief struct {
	Name string
	BriefReceipt
}

// ListBriefs reads the daily briefs saved in dir with their file names,
// newest day first. Files that are not briefs, and anything that is not an
// ordinary file, are skipped. A missing directory holds none.
func ListBriefs(dir string) ([]NamedBrief, error) {
	files, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, errors.New("cannot read the daily briefs")
	}
	var receipts []NamedBrief
	for _, f := range files {
		if !f.Type().IsRegular() {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dir, f.Name()))
		if r, ok := decodeBrief(raw); err == nil && ok {
			receipts = append(receipts, NamedBrief{f.Name(), r})
		}
	}
	slices.SortStableFunc(receipts, func(a, b NamedBrief) int { return strings.Compare(b.Request.Date, a.Request.Date) })
	return receipts, nil
}

// LoadBriefs reads the daily briefs saved in dir, newest day first. Files that
// are not briefs are skipped. A missing directory holds none.
func LoadBriefs(dir string) ([]BriefReceipt, error) {
	named, err := ListBriefs(dir)
	var receipts []BriefReceipt
	for _, n := range named {
		receipts = append(receipts, n.BriefReceipt)
	}
	return receipts, err
}

// ReadBrief reads one saved daily brief by its file name, as ListBriefs names
// it.
func ReadBrief(dir, name string) (BriefReceipt, error) {
	raw, err := readFileIn(dir, name)
	if err != nil {
		return BriefReceipt{}, err
	}
	r, ok := decodeBrief(raw)
	if !ok {
		return BriefReceipt{}, ErrNotFound
	}
	return r, nil
}

func decodeBrief(raw []byte) (BriefReceipt, bool) {
	var r BriefReceipt
	return r, json.Unmarshal(raw, &r) == nil && r.Request.Date != "" && r.Brief.BookID != ""
}

// --- collector ---------------------------------------------------------------

// CollectorSettings reads the rehearsal collector's settings file, without the
// settings that may hold a secret: only QUAL_ names are kept. A missing file
// holds none.
func CollectorSettings(file string) map[string]string {
	out := map[string]string{}
	f, err := os.Open(file)
	if err != nil {
		return out
	}
	defer func() { _ = f.Close() }()
	for scanner := bufio.NewScanner(io.LimitReader(f, 64<<10)); scanner.Scan(); {
		key, value, ok := strings.Cut(strings.TrimSpace(scanner.Text()), "=")
		if ok && strings.HasPrefix(key, "QUAL_") {
			out[key] = strings.Trim(value, `"'`)
		}
	}
	return out
}

// CollectorSettingsFile is where the collector's settings are kept under a
// user's home directory.
func CollectorSettingsFile(home string) string {
	return filepath.Join(home, ".config", "mantik", "qual-collect.env")
}

// CollectorCycles reads the collector's attempts from the journal in dir,
// newest first. An empty dir or a missing journal holds none.
func CollectorCycles(dir string) ([]service.QualCycleRecord, error) {
	if dir == "" {
		return nil, nil
	}
	f, err := os.Open(filepath.Join(dir, "qual-cycles.jsonl"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, errors.New("cannot read the collector's journal")
	}
	defer func() { _ = f.Close() }()
	out := []service.QualCycleRecord{}
	for scanner := bufio.NewScanner(io.LimitReader(f, 8<<20)); scanner.Scan(); {
		var r service.QualCycleRecord
		if json.Unmarshal(scanner.Bytes(), &r) == nil {
			out = append(out, r)
		}
	}
	slices.Reverse(out)
	return out, nil
}
