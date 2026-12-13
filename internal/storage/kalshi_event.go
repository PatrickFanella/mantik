package storage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
)

// KalshiEvent is one retained public event response with the fee terms and
// grouping flag read from it. FeeType and FeeMultiplier hold the event's
// overrides and are empty when the event sets none; the series terms apply then.
type KalshiEvent struct {
	EventTicker, SeriesTicker, FeeType, FeeMultiplier string
	MutuallyExclusive                                 bool
	Original, SHA256                                  string
	ObservedAt                                        time.Time
}

// KalshiEventReceipt counts what a record call stored or found already stored.
type KalshiEventReceipt struct{ Events, Unchanged int }

// parseKalshiEvent reads the stored fields from an event response.
func parseKalshiEvent(original string) (KalshiEvent, error) {
	var wire struct {
		Event struct {
			Ticker            string       `json:"event_ticker"`
			Series            string       `json:"series_ticker"`
			FeeType           *string      `json:"fee_type_override"`
			Multiplier        *json.Number `json:"fee_multiplier_override"`
			MutuallyExclusive bool         `json:"mutually_exclusive"`
		} `json:"event"`
	}
	if json.Unmarshal([]byte(original), &wire) != nil {
		return KalshiEvent{}, ErrInvalidKalshiRecord
	}
	v := KalshiEvent{EventTicker: wire.Event.Ticker, SeriesTicker: wire.Event.Series, MutuallyExclusive: wire.Event.MutuallyExclusive, Original: original}
	if wire.Event.FeeType != nil {
		v.FeeType = *wire.Event.FeeType
	}
	if wire.Event.Multiplier != nil {
		v.FeeMultiplier = wire.Event.Multiplier.String()
	}
	return v, nil
}

// NewKalshiEvent reads the stored fields from an event response. The result
// always matches its original, which is what the record calls check.
func NewKalshiEvent(original, sha256 string, observedAt time.Time) (KalshiEvent, error) {
	v, err := parseKalshiEvent(original)
	if err != nil {
		return v, err
	}
	v.SHA256, v.ObservedAt = sha256, observedAt
	return validateKalshiEvent(v)
}

func validateKalshiEvent(v KalshiEvent) (KalshiEvent, error) {
	v.ObservedAt = v.ObservedAt.UTC().Truncate(time.Microsecond)
	if !kalshiTicker.MatchString(v.EventTicker) || !kalshiTicker.MatchString(v.SeriesTicker) || v.Original == "" || !validKalshiHash(v.Original, v.SHA256) || !validKalshiTime(v.ObservedAt) {
		return v, ErrInvalidKalshiRecord
	}
	// The stored fields must be exactly what the retained response says.
	parsed, err := parseKalshiEvent(v.Original)
	if err != nil || parsed.EventTicker != v.EventTicker || parsed.SeriesTicker != v.SeriesTicker || parsed.FeeType != v.FeeType || parsed.FeeMultiplier != v.FeeMultiplier || parsed.MutuallyExclusive != v.MutuallyExclusive {
		return v, ErrInvalidKalshiRecord
	}
	return v, nil
}

func validateKalshiEvents(events []KalshiEvent) ([]KalshiEvent, error) {
	out := make([]KalshiEvent, len(events))
	seen := map[string]KalshiEvent{}
	for i, v := range events {
		var err error
		if out[i], err = validateKalshiEvent(v); err != nil {
			return nil, err
		}
		key := out[i].EventTicker + "\x00" + out[i].ObservedAt.Format(time.RFC3339Nano)
		if old, ok := seen[key]; ok && old != out[i] {
			return nil, fmt.Errorf("%w: conflicting event identity", ErrInvalidKalshiRecord)
		}
		seen[key] = out[i]
	}
	return out, nil
}

// RecordKalshiEvents retains event observations. An identical retry is
// counted as unchanged; changed content at a stored identity is refused and
// stores nothing from the batch.
func (m *Memory) RecordKalshiEvents(ctx context.Context, events []KalshiEvent) (KalshiEventReceipt, error) {
	if err := ctx.Err(); err != nil {
		return KalshiEventReceipt{}, err
	}
	events, err := validateKalshiEvents(events)
	if err != nil {
		return KalshiEventReceipt{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.kalshi.events == nil {
		m.kalshi.events = map[string][]KalshiEvent{}
	}
	find := func(v KalshiEvent) (KalshiEvent, bool) {
		for _, old := range m.kalshi.events[v.EventTicker] {
			if old.ObservedAt.Equal(v.ObservedAt) {
				return old, true
			}
		}
		return KalshiEvent{}, false
	}
	for _, v := range events {
		if old, ok := find(v); ok && old != v {
			return KalshiEventReceipt{}, fmt.Errorf("%w: conflicting event identity", ErrInvalidKalshiRecord)
		}
	}
	r := KalshiEventReceipt{}
	for _, v := range events {
		if _, ok := find(v); ok {
			r.Unchanged++
			continue
		}
		m.kalshi.events[v.EventTicker] = append(m.kalshi.events[v.EventTicker], v)
		r.Events++
	}
	return r, nil
}

// KalshiEventAsOf returns the newest observation of the event made at or
// before at. The bool is false when none was visible yet.
func (m *Memory) KalshiEventAsOf(ctx context.Context, eventTicker string, at time.Time) (KalshiEvent, bool, error) {
	if err := ctx.Err(); err != nil {
		return KalshiEvent{}, false, err
	}
	if !kalshiTicker.MatchString(eventTicker) || at.IsZero() {
		return KalshiEvent{}, false, ErrInvalidKalshiRecord
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	versions := append([]KalshiEvent(nil), m.kalshi.events[eventTicker]...)
	sort.Slice(versions, func(i, j int) bool { return versions[i].ObservedAt.Before(versions[j].ObservedAt) })
	for i := len(versions) - 1; i >= 0; i-- {
		if !versions[i].ObservedAt.After(at) {
			return versions[i], true, nil
		}
	}
	return KalshiEvent{}, false, nil
}

func (p *Postgres) RecordKalshiEvents(ctx context.Context, events []KalshiEvent) (KalshiEventReceipt, error) {
	events, err := validateKalshiEvents(events)
	if err != nil {
		return KalshiEventReceipt{}, err
	}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return KalshiEventReceipt{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended('mantik_kalshi_data',0))"); err != nil {
		return KalshiEventReceipt{}, err
	}
	r := KalshiEventReceipt{}
	for _, v := range events {
		var old KalshiEvent
		old.EventTicker, old.ObservedAt = v.EventTicker, v.ObservedAt
		err = tx.QueryRow(ctx, "SELECT series_ticker,fee_type,fee_multiplier,mutually_exclusive,original,sha256 FROM mantik_kalshi_events WHERE event_ticker=$1 AND observed_at=$2", v.EventTicker, v.ObservedAt).Scan(&old.SeriesTicker, &old.FeeType, &old.FeeMultiplier, &old.MutuallyExclusive, &old.Original, &old.SHA256)
		if err == nil {
			if old == v {
				r.Unchanged++
				continue
			}
			return KalshiEventReceipt{}, fmt.Errorf("%w: conflicting event identity", ErrInvalidKalshiRecord)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return KalshiEventReceipt{}, err
		}
		if _, err = tx.Exec(ctx, "INSERT INTO mantik_kalshi_events(event_ticker,observed_at,series_ticker,fee_type,fee_multiplier,mutually_exclusive,original,sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", v.EventTicker, v.ObservedAt, v.SeriesTicker, v.FeeType, v.FeeMultiplier, v.MutuallyExclusive, v.Original, v.SHA256); err != nil {
			return KalshiEventReceipt{}, err
		}
		r.Events++
	}
	return r, tx.Commit(ctx)
}

func (p *Postgres) KalshiEventAsOf(ctx context.Context, eventTicker string, at time.Time) (KalshiEvent, bool, error) {
	if !kalshiTicker.MatchString(eventTicker) || at.IsZero() {
		return KalshiEvent{}, false, ErrInvalidKalshiRecord
	}
	var v KalshiEvent
	err := p.pool.QueryRow(ctx, "SELECT event_ticker,observed_at,series_ticker,fee_type,fee_multiplier,mutually_exclusive,original,sha256 FROM mantik_kalshi_events WHERE event_ticker=$1 AND observed_at<=$2 ORDER BY observed_at DESC LIMIT 1", eventTicker, at.UTC().Truncate(time.Microsecond)).Scan(&v.EventTicker, &v.ObservedAt, &v.SeriesTicker, &v.FeeType, &v.FeeMultiplier, &v.MutuallyExclusive, &v.Original, &v.SHA256)
	if errors.Is(err, pgx.ErrNoRows) {
		return KalshiEvent{}, false, nil
	}
	if err != nil {
		return KalshiEvent{}, false, err
	}
	v.ObservedAt = v.ObservedAt.UTC()
	return v, true, nil
}
