package kalshi

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
	"time"
)

func testWeatherMakerRecipe(t *testing.T) *WeatherMakerRecipe {
	t.Helper()
	r, err := NewWeatherMakerRecipe(WeatherMakerParameters{ModelVersion: "calibrated-test", Policy: DefaultMakerPolicy()}, RecipeScope{Series: []string{"KXTEST"}}, DefaultWeatherMakerSafety(), ProspectiveKalshiEventEvaluation())
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func makerSnapshot(t *testing.T, s makerStore, at time.Time, event EventObservation, b *NotionalBook) RecipeSnapshot {
	t.Helper()
	snap := RecipeSnapshot{AsOf: at, Markets: s.markets, Books: s.books, Forecasts: s.predictions, Outcomes: s.settlements, Sleeve: b.SleeveState()}
	if e, err := NewSnapshotEvent(event); err == nil {
		snap.Events = []SnapshotEvent{e}
	} else {
		// An unreadable event must still reach validation, which refuses it.
		snap.Events = []SnapshotEvent{{EventObservation: event}}
	}
	return snap
}

// The recipe and PlaceWeatherMaker must agree on every maker test case.
func TestWeatherMakerRecipeMatchesPlaceWeatherMaker(t *testing.T) {
	cases := map[string]func(*makerStore, *EventObservation, *NotionalBook, time.Time){
		"quote":        func(*makerStore, *EventObservation, *NotionalBook, time.Time) {},
		"uncalibrated": func(s *makerStore, _ *EventObservation, _ *NotionalBook, _ time.Time) { s.settlements = nil },
		"future prediction": func(s *makerStore, _ *EventObservation, _ *NotionalBook, at time.Time) {
			s.predictions[len(s.predictions)-1].RecordedAt = at.Add(time.Second)
		},
		"future fees": func(_ *makerStore, e *EventObservation, _ *NotionalBook, at time.Time) {
			e.ObservedAt = at.Add(time.Second)
		},
		"future depth": func(s *makerStore, _ *EventObservation, _ *NotionalBook, at time.Time) {
			s.books[0].ObservedAt = at.Add(time.Second)
		},
		"held inventory": func(_ *makerStore, _ *EventObservation, b *NotionalBook, _ time.Time) { b.positions["OTHER/yes"] = 6 },
		"corrupt prediction": func(s *makerStore, _ *EventObservation, _ *NotionalBook, _ time.Time) {
			s.predictions[0].Probability = .9
		},
		"corrupt settlement": func(s *makerStore, _ *EventObservation, _ *NotionalBook, _ time.Time) {
			s.settlements[0].Yes = !s.settlements[0].Yes
		},
		"stale depth": func(s *makerStore, _ *EventObservation, _ *NotionalBook, at time.Time) {
			s.books[0].ObservedAt = at.Add(-time.Hour)
		},
		"wide spread": func(s *makerStore, _ *EventObservation, _ *NotionalBook, _ time.Time) {
			raw := `{"yes_dollars":[["0.20","8"]],"no_dollars":[["0.20","3"]]}`
			source := `{"orderbook_fp":` + raw + `}`
			s.books[0].Book, s.books[0].Original, s.books[0].SHA256 = json.RawMessage(raw), source, simHash(source)
		},
		"settled market": func(_ *makerStore, _ *EventObservation, b *NotionalBook, _ time.Time) { b.settlements["KXTEST"] = true },
		"pending elsewhere": func(_ *makerStore, _ *EventObservation, b *NotionalBook, at time.Time) {
			b.makers = map[string]MakerIntent{"other": {Order: SimOrder{ID: "other", MarketTicker: "KXOTHER", Side: "yes", Contracts: 4}, Active: true, ReservedMicros: 3 * dollarMicros, ExpiresAt: at.Add(time.Minute)}}
		},
	}
	recipe := testWeatherMakerRecipe(t)
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			s, at, id, event := makerFixture()
			b := newSim(t)
			change(&s, &event, b, at)
			snap := makerSnapshot(t, s, at, event, b)
			decisions, recipeErr := RunRecipe(recipe, snap)
			want, placeErr := b.PlaceWeatherMaker(context.Background(), s, recipe.IntentID("KXTEST", id, at), "KXTEST", id, at, event, DefaultMakerPolicy())
			if (recipeErr == nil) != (placeErr == nil) {
				t.Fatalf("recipe error %v, PlaceWeatherMaker error %v", recipeErr, placeErr)
			}
			if placeErr != nil {
				return
			}
			if (name == "quote" || name == "pending elsewhere") && want.Intent == nil {
				t.Fatal("fixture no longer quotes", want.Reason)
			}
			if len(decisions) != 1 || decisions[0].Subject != "KXTEST" {
				t.Fatalf("decisions %+v", decisions)
			}
			got := decisions[0]
			if want.Intent == nil {
				if len(got.Intents) != 0 || got.Reason != want.Reason {
					t.Fatalf("recipe %+v, PlaceWeatherMaker %+v", got, want)
				}
				return
			}
			if len(got.Intents) != 1 || got.Reason != "calibrated_net_edge" || !reflect.DeepEqual(*got.Intents[0].Maker, *want.Intent) {
				t.Fatalf("recipe %+v, PlaceWeatherMaker %+v", got, want.Intent)
			}
			in := got.Intents[0]
			if in.Order != want.Intent.Order || !in.PostOnly || in.ReservedMicros != want.Intent.ReservedMicros || in.FeeBoundMicros != want.Intent.FeeBoundMicros || !in.ExpiresAt.Equal(want.Intent.ExpiresAt) {
				t.Fatalf("intent summary differs: %+v", in)
			}
		})
	}
	if len(cases) < 10 {
		t.Fatal("too few cases")
	}
}

func TestWeatherMakerRecipeLeavesQuotedMarketsAlone(t *testing.T) {
	s, at, _, event := makerFixture()
	b := newSim(t)
	recipe := testWeatherMakerRecipe(t)
	first, err := RunRecipe(recipe, makerSnapshot(t, s, at, event, b))
	if err != nil || len(first) != 1 || len(first[0].Intents) != 1 {
		t.Fatal(first, err)
	}
	q := first[0].Intents[0]
	snap := makerSnapshot(t, s, at, event, b)
	snap.Sleeve.Resting = []RestingIntent{{ID: q.Order.ID, MarketTicker: "KXTEST", Side: q.Order.Side, Contracts: q.Order.Contracts, ReservedMicros: q.ReservedMicros, ExpiresAt: q.ExpiresAt}}
	again, err := RunRecipe(recipe, snap)
	if err != nil || len(again) != 1 || again[0].Reason != "quote_resting" || len(again[0].Intents) != 0 {
		t.Fatal("recipe stacked a second quote", again, err)
	}
	// A market outside scope gets no decision at all.
	other, err := NewWeatherMakerRecipe(recipe.params, RecipeScope{Series: []string{"KXHIGHNY"}}, DefaultWeatherMakerSafety(), ProspectiveKalshiEventEvaluation())
	if err != nil {
		t.Fatal(err)
	}
	if d, err := RunRecipe(other, makerSnapshot(t, s, at, event, b)); err != nil || len(d) != 0 {
		t.Fatal("recipe traded outside its scope", d, err)
	}
}

func TestRecipeIdentityCoversEveryDeclaredPart(t *testing.T) {
	base := testWeatherMakerRecipe(t).Spec()
	id, err := RecipeIdentity(base)
	if err != nil || len(id) != 64 {
		t.Fatal(id, err)
	}
	if again, _ := RecipeIdentity(testWeatherMakerRecipe(t).Spec()); again != id {
		t.Fatal("identity is not deterministic")
	}
	// Key order and whitespace in the parameters do not change the identity.
	var params map[string]any
	if err := json.Unmarshal(base.Parameters, &params); err != nil {
		t.Fatal(err)
	}
	reordered := base
	reordered.Parameters = json.RawMessage(`{ "policy": ` + mustJSON(t, params["policy"]) + `, "model_version": "calibrated-test" }`)
	if same, err := RecipeIdentity(reordered); err != nil || same != id {
		t.Fatal("canonical parameters changed identity", same, err)
	}
	changes := map[string]func(*RecipeSpec){
		"name":       func(s *RecipeSpec) { s.Name = "kalshi-weather-maker-alt" },
		"version":    func(s *RecipeSpec) { s.Version = 2 },
		"parameters": func(s *RecipeSpec) { s.Parameters = json.RawMessage(`{"model_version":"other"}`) },
		"scope":      func(s *RecipeSpec) { s.Scope.Series = []string{"KXHIGHCHI"} },
		"market cap": func(s *RecipeSpec) { s.Safety.MaxMarketMicros-- },
		"event cap": func(s *RecipeSpec) {
			s.Safety.MaxEventMicros = 49 * dollarMicros
			s.Safety.MaxMarketMicros = 40 * dollarMicros
		},
		"sleeve cap": func(s *RecipeSpec) { s.Safety.MaxSleeveMicros = 60 * dollarMicros },
		"book age":   func(s *RecipeSpec) { s.Safety.MaxBookAge = 10 * time.Minute },
		"loss brake": func(s *RecipeSpec) { s.Safety.DailyLossBrakeMicros = 20 * dollarMicros },
		"forecast":   func(s *RecipeSpec) { s.Safety.MaxForecastAge = 20 * time.Minute },
		"evaluation": func(s *RecipeSpec) { s.Evaluation.MinimumEvents = 80 },
		"drawdown":   func(s *RecipeSpec) { s.Evaluation.MaximumDrawdown = .2 },
	}
	for name, change := range changes {
		spec := testWeatherMakerRecipe(t).Spec()
		change(&spec)
		other, err := RecipeIdentity(spec)
		if err != nil || other == id {
			t.Fatalf("%s: changing it kept identity %s (%v)", name, other, err)
		}
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestRecipeWithoutSafetyOrEvaluationIsRefused(t *testing.T) {
	recipe := testWeatherMakerRecipe(t)
	registry := NewRecipeRegistry()
	id, err := registry.Register(recipe)
	if err != nil {
		t.Fatal(err)
	}
	if got, ok := registry.Lookup(id); !ok || got != Recipe(recipe) {
		t.Fatal("registered recipe not found")
	}
	for name, change := range map[string]func(*RecipeSpec){
		"no safety":        func(s *RecipeSpec) { s.Safety = SafetyConditions{} },
		"no evaluation":    func(s *RecipeSpec) { s.Evaluation = RecipeEvaluation{} },
		"lowered bar":      func(s *RecipeSpec) { s.Evaluation.MinimumEvents = 30 },
		"longer window":    func(s *RecipeSpec) { s.Evaluation.WindowSessions = 252 },
		"deeper drawdown":  func(s *RecipeSpec) { s.Evaluation.MaximumDrawdown = .5 },
		"separate K":       func(s *RecipeSpec) { s.Evaluation.SharedFamily = false },
		"unknown policy":   func(s *RecipeSpec) { s.Evaluation.Policy = "in-sample-v1" },
		"no loss brake":    func(s *RecipeSpec) { s.Safety.DailyLossBrakeMicros = 0 },
		"no stale limit":   func(s *RecipeSpec) { s.Safety.MaxBookAge = 0 },
		"inverted caps":    func(s *RecipeSpec) { s.Safety.MaxMarketMicros = s.Safety.MaxEventMicros + 1 },
		"over book":        func(s *RecipeSpec) { s.Safety.MaxSleeveMicros = maxRecipeCapMicros + 1 },
		"no scope":         func(s *RecipeSpec) { s.Scope.Series = nil },
		"no parameters":    func(s *RecipeSpec) { s.Parameters = json.RawMessage(`{}`) },
		"no version":       func(s *RecipeSpec) { s.Version = 0 },
		"unsorted scope":   func(s *RecipeSpec) { s.Scope.Series = []string{"KXZ", "KXA"} },
		"duplicated scope": func(s *RecipeSpec) { s.Scope.Series = []string{"KXA", "KXA"} },
	} {
		spec := recipe.Spec()
		change(&spec)
		if _, err := NewRecipeRegistry().Register(specRecipe{spec}); err == nil {
			t.Fatalf("%s: registered", name)
		}
		if _, err := RunRecipe(specRecipe{spec}, RecipeSnapshot{AsOf: time.Now()}); err == nil {
			t.Fatalf("%s: ran", name)
		}
	}
	// A label names one identity; a change needs a new version.
	changed := recipe.Spec()
	changed.Safety.DailyLossBrakeMicros--
	if _, err := registry.Register(specRecipe{changed}); err == nil {
		t.Fatal("same label registered with a second identity")
	}
	if _, err := NewWeatherMakerRecipe(recipe.params, recipe.spec.Scope, SafetyConditions{MaxMarketMicros: 1, MaxEventMicros: 1, MaxSleeveMicros: 1, MaxMarketAge: time.Minute, MaxBookAge: time.Minute, MaxForecastAge: time.Minute, DailyLossBrakeMicros: 1}, ProspectiveKalshiEventEvaluation()); err == nil {
		t.Fatal("policy older than its stale-data limit accepted")
	}
	def, err := DefaultWeatherMakerRecipe()
	if err != nil || def.Spec().Label() != "kalshi-weather-maker-v1" || !def.Spec().Scope.Contains("KXHIGHCHI-26DEC14-B45") || def.Spec().Scope.Contains("KXHIGHCHIX-1") {
		t.Fatal(def, err)
	}
}

// specRecipe declares a spec and returns whatever intents it holds.
type specRecipe struct{ spec RecipeSpec }

func (r specRecipe) Spec() RecipeSpec                                { return r.spec }
func (r specRecipe) Decide(RecipeSnapshot) ([]RecipeDecision, error) { return nil, nil }

type fixedRecipe struct {
	spec      RecipeSpec
	decisions []RecipeDecision
}

func (r fixedRecipe) Spec() RecipeSpec                                { return r.spec }
func (r fixedRecipe) Decide(RecipeSnapshot) ([]RecipeDecision, error) { return r.decisions, nil }

func TestRunRecipeRefusesLaterDataAndBadIntents(t *testing.T) {
	recipe := testWeatherMakerRecipe(t)
	for name, change := range map[string]func(*RecipeSnapshot){
		"no clock":       func(s *RecipeSnapshot) { s.AsOf = time.Time{} },
		"market":         func(s *RecipeSnapshot) { s.Markets[0].ObservedAt = s.AsOf.Add(time.Nanosecond) },
		"book":           func(s *RecipeSnapshot) { s.Books[0].ObservedAt = s.AsOf.Add(time.Nanosecond) },
		"event":          func(s *RecipeSnapshot) { s.Events[0].ObservedAt = s.AsOf.Add(time.Nanosecond) },
		"event terms":    func(s *RecipeSnapshot) { s.Events[0].MutuallyExclusive = true },
		"forecast clock": func(s *RecipeSnapshot) { s.Forecasts[0].AsOf = s.AsOf.Add(time.Nanosecond) },
		"outcome":        func(s *RecipeSnapshot) { s.Outcomes[0].ObservedAt = s.AsOf.Add(time.Nanosecond) },
		"overdrawn": func(s *RecipeSnapshot) {
			s.Sleeve.Resting = []RestingIntent{{ID: "r", ReservedMicros: s.Sleeve.CashMicros + 1}}
		},
		"short": func(s *RecipeSnapshot) { s.Sleeve.Positions["KXTEST/yes"] = -1 },
	} {
		s, at, _, event := makerFixture()
		snap := makerSnapshot(t, s, at, event, newSim(t))
		change(&snap)
		if _, err := RunRecipe(recipe, snap); err == nil {
			t.Fatalf("%s: snapshot accepted", name)
		}
	}
	s, at, _, event := makerFixture()
	snap := makerSnapshot(t, s, at, event, newSim(t))
	good := RecipeIntent{Order: SimOrder{ID: "x", MarketTicker: "KXTEST", Side: "yes", Action: "buy", Limit: "0.40", Contracts: 1, At: at}, ExpiresAt: at.Add(time.Minute), ReservedMicros: 500000}
	if _, err := RunRecipe(fixedRecipe{recipe.Spec(), []RecipeDecision{{Subject: "KXTEST", Reason: "test", Intents: []RecipeIntent{good}}}}, snap); err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*RecipeIntent){
		"out of scope": func(in *RecipeIntent) { in.Order.MarketTicker = "KXOTHER" },
		"later clock":  func(in *RecipeIntent) { in.Order.At = at.Add(time.Second) },
		"expired":      func(in *RecipeIntent) { in.ExpiresAt = at },
		"bad limit":    func(in *RecipeIntent) { in.Order.Limit = "1.00" },
		"no contracts": func(in *RecipeIntent) { in.Order.Contracts = 0 },
		"over cash":    func(in *RecipeIntent) { in.ReservedMicros = snap.Sleeve.CashMicros + 1 },
	} {
		bad := good
		change(&bad)
		if _, err := RunRecipe(fixedRecipe{recipe.Spec(), []RecipeDecision{{Subject: "KXTEST", Reason: "test", Intents: []RecipeIntent{bad}}}}, snap); err == nil {
			t.Fatalf("%s: intent accepted", name)
		}
	}
	twice := []RecipeDecision{{Subject: "KXTEST", Reason: "test", Intents: []RecipeIntent{good, good}}}
	if _, err := RunRecipe(fixedRecipe{recipe.Spec(), twice}, snap); err == nil {
		t.Fatal("duplicate intent identifier accepted")
	}
	if _, err := RunRecipe(fixedRecipe{recipe.Spec(), []RecipeDecision{{Subject: "KXTEST"}}}, snap); err == nil {
		t.Fatal("decision without a reason accepted")
	}
}

func TestSnapshotEventReadsExclusivityAndFeeTerms(t *testing.T) {
	at := time.Date(2026, 12, 13, 15, 0, 0, 0, time.UTC)
	raw := `{"event":{"event_ticker":"KXHIGHNY-26DEC14","series_ticker":"KXHIGHNY","mutually_exclusive":true,"fee_type_override":"quadratic_with_maker_fees","fee_multiplier_override":0.5}}`
	e, err := NewSnapshotEvent(EventObservation{Ticker: "KXHIGHNY-26DEC14", Original: raw, SHA256: simHash(raw), ObservedAt: at})
	if err != nil || !e.MutuallyExclusive || e.SeriesTicker != "KXHIGHNY" || e.FeeTypeOverride != "quadratic_with_maker_fees" || e.FeeMultiplierOverride != "0.5" {
		t.Fatal(e, err)
	}
	if _, err := NewSnapshotEvent(EventObservation{Ticker: "KXHIGHNY-26DEC14", Original: raw, SHA256: simHash("other"), ObservedAt: at}); err == nil {
		t.Fatal("event with a wrong hash accepted")
	}
	plain, err := NewSnapshotEvent(simEvent(at))
	if err != nil || plain.MutuallyExclusive || plain.FeeTypeOverride != "" || plain.FeeMultiplierOverride != "" {
		t.Fatal(plain, err)
	}
	b := newSim(t)
	b.positions["KXTEST/yes"] = 2
	b.settlements["KXOLD"] = true
	b.makers = map[string]MakerIntent{"q": {Order: SimOrder{ID: "q", MarketTicker: "KXTEST", Side: "no", Contracts: 3}, Active: true, ReservedMicros: 7}, "gone": {Order: SimOrder{ID: "gone"}, ReservedMicros: 9}}
	state := b.SleeveState()
	if state.CashMicros != 100*dollarMicros || state.Positions["KXTEST/yes"] != 2 || len(state.Resting) != 1 || state.Resting[0].ReservedMicros != 7 || len(state.Settled) != 1 {
		t.Fatal(state)
	}
	state.Positions["KXTEST/yes"] = 5
	if b.positions["KXTEST/yes"] != 2 {
		t.Fatal("sleeve state shares the book's positions")
	}
}
