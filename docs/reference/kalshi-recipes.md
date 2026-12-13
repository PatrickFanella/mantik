# Kalshi recipes

A recipe is one versioned Kalshi strategy for Mantik's own paper book. It is
code in `internal/kalshi/recipe.go`; a model cannot write, change or activate
one. Each recipe version declares:

- its **parameters**, as a JSON object;
- its **scope**, the Kalshi series it may trade (a market or event is in scope
  when its ticker is the series ticker or starts with it and a hyphen);
- its **safety conditions**;
- its **evaluation**, the assessment its forward trial uses.

`ValidateRecipeSpec` and `RecipeRegistry.Register` refuse a recipe that lacks
any of these. `RecipeRegistry` lets a label such as `kalshi-weather-maker-v1`
name only one identity, so any change needs a new version.

## Identity

`RecipeIdentity` is the SHA-256, in hex, of the canonical JSON of the name,
version, parameters, scope, safety conditions and evaluation. Parameters are
re-encoded with sorted keys and no whitespace, so formatting does not change
the identity; changing any value does.

## Safety conditions

| Field | Meaning |
| --- | --- |
| `max_market_micros`, `max_event_micros`, `max_sleeve_micros` | Caps on pending reserves plus worst-case $1-per-contract inventory, per market, per event and per sleeve. Each is at most the next, and the sleeve cap is at most the $10,000 book. |
| `max_market_age_ns`, `max_book_age_ns`, `max_forecast_age_ns` | Stale-data limits, each at most a day. A forecast age of 0 declares that the recipe reads no forecasts. |
| `daily_loss_brake_micros` | The sleeve's daily loss brake, at most its cap. |

The recipe declares these conditions and its identity includes them. The cycle
([#406](https://github.com/subculture-collective/mantik/issues/406)) enforces
them; recipes do not run on a schedule yet.

## Evaluation

The only accepted policy is `prospective-kalshi-event-v1`, the owner's
decision of 2026-12-13: at least 60 settled events with a fill, a 126-session
window, drawdown within 30%, and `K` shared with stock trials. Brier scores
against the market's implied probability are diagnostics. A recipe may be
stricter (more events, a shorter window, a smaller drawdown) but not weaker.

## Snapshot and decisions

`Recipe.Decide` takes one `RecipeSnapshot` and nothing else: no context, store
or client, so it cannot call a provider. The snapshot is a plain value with an
`AsOf` time and:

- markets (status and close time) and order books, per market;
- events, with whether their markets are mutually exclusive and any fee
  overrides, read from the retained original by `NewSnapshotEvent`;
- weather forecasts and official outcomes, from which calibration is derived;
- the sleeve's own state: cash, positions, resting intents and settled markets
  (`NotionalBook.SleeveState` copies it from an in-memory book).

`RunRecipe` refuses a snapshot holding any row observed after `AsOf`, event
terms that differ from their source, or a sleeve whose reserves exceed its
cash. It then asks the recipe once and refuses its answer if an intent is out
of scope, not at `AsOf`, already expired, reuses an identifier or reserves
more cash than the sleeve has free.

Each `RecipeDecision` names a market or event and a reason. With no intents it
is an abstention; several intents in one decision belong together, such as the
legs of an arbitrage.

## `kalshi-weather-maker-v1`

The [maker policy](kalshi-maker.md) in recipe form. Its parameters are the
forecast model version and the `MakerPolicy`; `DefaultWeatherMakerRecipe` uses
`daily-high-normal-v1`, the default policy, the `KXHIGHCHI` and `KXHIGHNY`
series, $50 caps (5% of a $1,000 trial sleeve), 15-minute stale-data limits, a
$25 daily loss brake and `prospective-kalshi-event-v1`. The policy may not
accept data older than the declared stale-data limits.

For each market in scope it takes the newest open forecast of its model
version and makes the same decision as `PlaceWeatherMaker`, which now calls the
same code. A market the sleeve already quotes is left alone (`quote_resting`),
and each new quote's reserve counts against the next market. Intent
identifiers derive from the recipe identity, market, forecast and clock, so a
repeated run asks for the same order.
