package cli

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/domain"
	"git.subcult.tv/subculture-collective/mantik/internal/secfilings"
	"git.subcult.tv/subculture-collective/mantik/internal/service"
	"git.subcult.tv/subculture-collective/mantik/internal/socialwatch"
	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// TestWebSocialFixture writes what the service answers for the Social tab's
// Accounts, Posts, Research started and Insider filings, and the rows each
// terminal pane makes of it. The web app's tests read both files and expect
// its own sections to give the same rows, order and tones. Times are left out
// of the rows, because each side writes them in its own zone. Rewrite them with
// UPDATE_WEB_FIXTURES=1.
func TestWebSocialFixture(t *testing.T) {
	now := time.Date(2026, 12, 12, 20, 44, 0, 0, time.UTC)
	hour := time.Hour
	watch := func(id, handle, account, provider string, symbols []string, anyStock, enabled bool, checked time.Time, failure string) socialwatch.WatchView {
		return socialwatch.WatchView{
			Policy: socialwatch.PolicyRecord{Command: socialwatch.PolicyCommand{ID: "cmd-" + id, Policy: socialwatch.Policy{
				ID: id, Provider: provider, AccountID: account, Symbols: symbols, AnyStock: anyStock, Behavior: "research", MaxObservationDelaySeconds: 7200, Enabled: enabled}},
				Version: 3, RegisteredAt: now.Add(-72 * hour), SHA256: "ab" + id},
			ConnectorStatus: "polling", ConnectorHandle: handle, ConnectorError: failure, LastCheckedAt: checked,
		}
	}
	capture := func(seq int, watchID, account, kind, text string, symbols []string, at time.Time, research, duplicate bool) socialwatch.Entry {
		c := &socialwatch.CaptureRecord{
			Command:      socialwatch.CaptureCommand{ID: "cap-" + watchID, WatchID: watchID},
			Source:       socialwatch.Original{Source: socialwatch.SourceRef{Provider: "bluesky", AccountID: account, PostID: "at://did:plc:" + account + "/app.bsky.feed.post/3k" + watchID}, Kind: kind, OccurredAt: at, ObservedAt: at.Add(40 * time.Second), Text: text, Symbols: symbols},
			PolicyStatus: "watch_matched", ResearchRequestDuplicate: duplicate,
		}
		if research {
			c.ResearchRequest = &socialwatch.ResearchRequest{ID: "req-" + watchID}
		}
		return socialwatch.Entry{Sequence: seq, At: at, Capture: c, SHA256: fmt.Sprintf("%064x", seq)}
	}
	catalog := socialwatch.Catalog{
		ReceiverID: "receiver-1",
		Archived:   &socialwatch.ArchiveMark{Through: 2, Dispatches: 4, At: now.Add(-hour)},
		Watches: []socialwatch.WatchView{
			watch("watch-ann", "ann.bsky.social", "did-ann", "bluesky", []string{"AAPL", "MSFT"}, false, true, now.Add(-time.Minute), ""),
			watch("watch-bob", "", "did-bob", "bluesky", nil, true, true, now.Add(-30*time.Hour), "bluesky_rate_limited"),
			watch("watch-cy", "cy.example.com", "did-cy", "bluesky", []string{"SPY"}, false, false, now.Add(-90*24*hour), ""),
			watch("watch-dee", "dee.example.com", "did-dee", "bluesky", []string{"NVDA"}, false, true, time.Time{}, ""),
			watch("watch-eli", "eli", "acct-eli", "x", []string{"TSLA"}, false, true, now.Add(-time.Hour), ""),
			watch("watch-fay", "fay.example.com", "did-fay", "bluesky", []string{"QQQ"}, false, true, now.Add(-time.Hour), "token_expired"),
		},
		History: []socialwatch.Entry{
			{Sequence: 1, At: now.Add(-80 * hour), Policy: &socialwatch.PolicyRecord{}},
			capture(3, "watch-ann", "did-ann", "post", "Buying more $AAPL\n\tafter the call.", []string{"AAPL"}, now.Add(-5*hour), true, false),
			capture(4, "watch-ann", "did-ann", "repost", "$MSFT and $AAPL again", []string{"MSFT", "AAPL"}, now.Add(-4*hour), false, true),
			capture(5, "watch-bob", "did-bob", "post", "Any stock: $GME", []string{"GME"}, now.Add(-3*hour), false, false),
			capture(6, "watch-ann", "did-ann", "quote", "Same sequence as the archive's last entry", []string{"AAPL"}, now.Add(-2*hour), false, false),
			capture(7, "watch-unknown", "did-gone", "post", "An account nobody follows now: $XYZ", []string{"XYZ"}, now.Add(-hour), false, false),
		},
	}
	archive := storage.SocialArchivePage{ReceiverID: "receiver-1", Entries: []socialwatch.Entry{
		capture(1, "watch-cy", "did-cy", "post", "An archived post about $SPY", []string{"SPY"}, now.Add(-100*hour), false, false),
		capture(2, "watch-ann", "did-ann", "post", "Another archived post", []string{"AAPL"}, now.Add(-90*hour), true, false),
		capture(6, "watch-ann", "did-ann", "quote", "Same sequence as the archive's last entry", []string{"AAPL"}, now.Add(-2*hour), false, false),
	}}
	noHistory := socialwatch.Catalog{ReceiverID: "receiver-1"}

	filing := func(accession, symbol, outcome string, cents int64, accepted time.Time, owners ...string) secfilings.MarketFiling {
		m := secfilings.MarketFiling{Accession: accession, Form: "4", AcceptedAt: accepted, ProcessedAt: accepted.Add(time.Minute), IssuerCIK: "0000320193", IssuerName: "Apple Inc.", Symbol: symbol, Outcome: outcome, PurchaseCents: cents, PurchaseShares: 1000}
		for _, o := range owners {
			m.Owners = append(m.Owners, secfilings.MarketOwner{CIK: "000111", Name: o, Roles: []string{"officer", "director"}, OfficerTitle: "CEO"})
		}
		if outcome == "case_opened" {
			m.CaseID = "case-" + accession
		}
		return m
	}
	filings := service.SecMarketFilings{Configured: true, ThresholdCents: 10_000_000, MaxCasesPerDay: 3, PolledAt: now, Filings: []secfilings.MarketFiling{ // oldest first
		filing("0000320193-26-000001", "AAPL", "case_opened", 250_000_000, now.Add(-10*hour), "Tim Cook"),
		filing("0000320193-26-000002", "AAPL", "below_threshold", 5_000_000, now.Add(-9*hour), "A. Jones", "B. Smith"),
		filing("0000320193-26-000003", "", "unmapped_issuer", 0, now.Add(-8*hour)),
		filing("0000320193-26-000004", "MSFT", "case_capacity", 1_234_500_000, now.Add(-7*hour), "S. Nadella"),
		filing("0000320193-26-000005", "NVDA", "unreadable", 0, now.Add(-6*hour)),
		filing("0000320193-26-000006", "TSLA", "ten_percent_owner_only", 99_900_000, now.Add(-5*hour), "Big Fund"),
		filing("0000320193-26-000007", "GME", "a_new_outcome", 100_000, now.Add(-4*hour), "R. Cohen"),
		filing("0000320193-26-000008", "AMD", "sale_recorded", 0, now.Add(-3*hour), "L. Su"),
		filing("0000320193-26-000009", "IBM", "daily_limit", 125_000_000, now.Add(-2*hour), "A. Krishna"), // $1.25M: Go rounds the tie to $1.2M
	}}
	opened := storage.SECMarketResearchCatalog{Capacity: 256, Archived: 2, Records: []domain.SECMarketResearchDispatch{{CaseID: "case-0000320193-26-000001"}}}
	closed := func(accession, symbol string, cents int64, accepted time.Time) storage.ArchivedSECMarketCase {
		return storage.ArchivedSECMarketCase{Dispatch: domain.SECMarketResearchDispatch{CaseID: "case-" + accession, At: accepted.Add(time.Minute), Command: domain.SECMarketResearchCommand{Accession: accession, Symbol: symbol, PurchaseCents: cents, AcceptedAt: accepted, Question: "Why did the CEO buy?"}}}
	}
	insiderArchive := storage.SECMarketArchivePage{Archived: 2, Cases: []storage.ArchivedSECMarketCase{
		closed("0000320193-26-000001", "AAPL", 250_000_000, now.Add(-10*hour)), // also in the recent filings, so left out
		closed("0000789019-26-000099", "MSFT", 1_200_000_000, now.Add(-72*hour)),
		closed("0000789019-26-000098", "", 12_300_000_000, now.Add(-96*hour)),
	}}
	unconfigured := service.SecMarketFilings{}
	noFilings := service.SecMarketFilings{Configured: true, ThresholdCents: 10_000_000, MaxCasesPerDay: 3}

	dispatch := func(at time.Time, links ...domain.SocialResearchDispatchLink) domain.SocialResearchDispatch {
		return domain.SocialResearchDispatch{At: at, Links: links, Schema: "mantik-social-research-dispatch-v1"}
	}
	research := []domain.SocialResearchDispatch{ // oldest first, as the service lists them
		dispatch(now.Add(-48*hour), domain.SocialResearchDispatchLink{Symbol: "AAPL", CaseID: "case-1"}),
		dispatch(now.Add(-30*hour), domain.SocialResearchDispatchLink{Symbol: "MSFT", CaseID: "case-2"}, domain.SocialResearchDispatchLink{Symbol: "AAPL", CaseID: "case-3"}),
		dispatch(now.Add(-20*hour), domain.SocialResearchDispatchLink{Symbol: "AAPL", CaseID: "case-4"}),
		dispatch(now.Add(-10 * hour)),
		dispatch(now.Add(-hour), domain.SocialResearchDispatchLink{Symbol: "AAPL", CaseID: "case-5"}),
		dispatch(time.Time{}, domain.SocialResearchDispatchLink{Symbol: "failed", CaseID: "pending"}),
	}
	researchPane := func(records []domain.SocialResearchDispatch) tuiPane {
		raw, err := json.Marshal(map[string]any{"records": records})
		if err != nil {
			t.Fatal(err)
		}
		v, err := decodeOrdered(raw)
		if err != nil {
			t.Fatal(err)
		}
		items, _ := jsonPath(v, "records").([]any)
		return recordPane(items, researchStartedColumns, true, researchStartedEmpty)
	}

	// The insider pane's head lines are one paragraph the terminal app wraps; the web
	// app draws it as one line, so the fixture joins it.
	insider := func(f service.SecMarketFilings, o storage.SECMarketResearchCatalog, a *storage.SECMarketArchivePage) map[string]any {
		p := insiderPane(f, o, a)
		out := systemFixture(p, 0)
		head := ""
		if p.head != nil {
			head = ansiEscape.ReplaceAllString(strings.Join(strings.Fields(strings.Join(p.head(200), " ")), " "), "")
		}
		return map[string]any{"headLines": head, "empty": p.empty, "rows": out.Rows}
	}
	social := func(p tuiPane, timeColumns ...int) map[string]any {
		out := systemFixture(p, timeColumns...)
		return map[string]any{"empty": p.empty, "rows": out.Rows}
	}

	checkSystemFixtures(t, "TestWebSocialFixture", map[string]any{
		"social-input.json": map[string]any{
			"catalog": catalog, "no_history": noHistory, "archive": archive,
			"filings": filings, "opened": opened, "insider_archive": insiderArchive, "unconfigured": unconfigured, "no_filings": noFilings,
			"research": map[string]any{"records": research},
		},
		"social.json": map[string]any{
			"accounts":             social(watchesPane(catalog), 4),
			"accounts_none":        social(watchesPane(noHistory), 4),
			"posts":                social(postsPane(catalog, nil), 0),
			"posts_with_archive":   social(postsPane(catalog, &archive), 0),
			"posts_none":           social(postsPane(noHistory, nil), 0),
			"insider":              insider(filings, opened, nil),
			"insider_with_archive": insider(filings, opened, &insiderArchive),
			"insider_none":         insider(noFilings, storage.SECMarketResearchCatalog{Capacity: 256}, nil),
			"insider_unconfigured": insider(unconfigured, storage.SECMarketResearchCatalog{}, nil),
			"research":             social(researchPane(research), 1),
			"research_none":        social(researchPane(nil), 1),
		},
	})

	// The limits the Limits page draws bars against.
	checkSystemFixtures(t, "TestWebSocialFixture", map[string]any{
		"social-limits.json": map[string]int{"max_entries": socialwatch.MaxEntries, "max_research_dispatches": storage.MaxSocialResearchDispatches},
	})
}
