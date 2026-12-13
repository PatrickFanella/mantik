// Package recordlists names the service's catalogues in the reader's words.
// The terminal app's Records › All records and the web app's
// GET /api/record-lists both list them from here, so the two cannot differ.
package recordlists

import "slices"

// List is one catalogue: what it holds and the service path that reads it.
type List struct {
	Title string `json:"title"`
	Path  string `json:"path"`
}

var all = []List{
	{"Books, gates, windows and price history", "/v1/trading-records"}, {"Research cases", "/v1/cases"}, {"Recorded problems", "/v1/exceptions?limit=100"}, {"Activity", "/v1/activity?limit=100"},
	{"Followed accounts and posts", "/v1/social-history"}, {"Research started from posts", "/v1/social-research-dispatches"}, {"How quickly posts arrive", "/v1/social-delay-profile"},
	{"Insider filings, all stocks", "/v1/sec-market-filings"}, {"Research started from insider filings", "/v1/sec-market-research"},
	{"Methods", "/v1/library"}, {"News cases", "/v1/news-cases"}, {"News extractions", "/v1/news-extractions"}, {"Local news captures", "/v1/news-local-captures"}, {"Switchyard news captures", "/v1/news-switchyard-captures"},
	{"Research questions", "/v1/hypotheses"}, {"Research candidates", "/v1/candidates"}, {"Generated candidates", "/v1/generated-candidates"}, {"Candidate runs planned", "/v1/candidate-generation-intents"}, {"Candidate runs finished", "/v1/candidate-generation-outcomes"},
	{"Candidate worker runs planned", "/v1/candidate-worker-intents"}, {"Candidate worker runs finished", "/v1/candidate-worker-outcomes"}, {"Admission reviews", "/v1/admission-reviews"},
	{"Paper strategies", "/v1/paper-strategies"}, {"Paper decisions", "/v1/paper-decisions"}, {"Paper outcomes", "/v1/paper-outcomes"}, {"Paper attribution", "/v1/paper-attribution"}, {"Paper accounts", "/v1/paper-accounts"}, {"Decision reviews", "/v1/paper-decision-reviews"}, {"Decision review cases", "/v1/decision-review-cases"},
	{"Paper evaluation plans", "/v1/paper-evaluation-declarations"}, {"Paper evaluation results", "/v1/paper-evaluation-assessments"}, {"Paper record archives", "/v1/paper-record-archives"},
	{"Allocation rules", "/v1/allocation-policies"}, {"Allocation comparisons", "/v1/allocation-comparisons"}, {"Feed collectors", "/v1/feed-collectors"}, {"Feed archives", "/v1/feed-archives"}, {"Feed rules", "/v1/feed-readiness-policy"},
	{"Corporate action sources", "/v1/corporate-action-sources"}, {"Corporate reference sources", "/v1/corporate-reference-sources"}, {"Health", "/v1/operations"}, {"Service status", "/v1/status"}, {"Supervision tools", "/v1/supervision/tools"}, {"Broker account", "/v1/broker-account"},
	{"Market scans", "/v1/market/scans"},
	{"Forward trials and their admission runs", "/v1/forward-trials"}, {"Theories with their checks, trials and outcomes", "/v1/theory-records"}, {"Theory outcomes by kind", "/v1/theory-outcomes"},
}

// All returns the catalogues in the order the apps show them.
func All() []List { return slices.Clone(all) }
