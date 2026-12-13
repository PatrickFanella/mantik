package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"testing"
	"time"

	"git.subcult.tv/subculture-collective/mantik/migrations"
)

type kalshiEventBackend interface {
	RecordKalshiEvents(context.Context, []KalshiEvent) (KalshiEventReceipt, error)
	KalshiEventAsOf(context.Context, string, time.Time) (KalshiEvent, bool, error)
}

func TestMemoryKalshiEvents(t *testing.T) { kalshiEventContracts(t, NewMemory()) }
func TestPostgresContractsKalshiEvents(t *testing.T) {
	p := timerPostgres(t, "kalshi_events")
	kalshiEventContracts(t, p)
	at := time.Date(2030, 1, 1, 0, 0, 0, 0, time.UTC)
	before, ok, err := p.KalshiEventAsOf(context.Background(), "KXEV-1", at)
	if err != nil || !ok {
		t.Fatal(before, ok, err)
	}
	for range 2 {
		if _, err := p.pool.Exec(context.Background(), migrations.KalshiEvents); err != nil {
			t.Fatal("event migration replay", err)
		}
	}
	after, _, err := p.KalshiEventAsOf(context.Background(), "KXEV-1", at)
	if err != nil || before != after {
		t.Fatal("migration replay changed observations", err)
	}
	for _, sql := range []string{"UPDATE mantik_kalshi_events SET sha256='invalid'", "DELETE FROM mantik_kalshi_events", "TRUNCATE mantik_kalshi_events"} {
		if _, err := p.pool.Exec(context.Background(), sql); err == nil {
			t.Fatal("immutable table operation admitted", sql)
		}
	}
}

func testKalshiEvent(t *testing.T, raw string, at time.Time) KalshiEvent {
	t.Helper()
	sum := sha256.Sum256([]byte(raw))
	v, err := NewKalshiEvent(raw, hex.EncodeToString(sum[:]), at)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func kalshiEventContracts(t *testing.T, s kalshiEventBackend) {
	t.Helper()
	ctx := context.Background()
	at := time.Date(2026, 1, 2, 3, 4, 5, 123456000, time.UTC)
	first := testKalshiEvent(t, `{"event":{"event_ticker":"KXEV-1","series_ticker":"KXEV","mutually_exclusive":true,"fee_type_override":null,"fee_multiplier_override":null}}`, at)
	if first.FeeType != "" || first.FeeMultiplier != "" || !first.MutuallyExclusive || first.SeriesTicker != "KXEV" {
		t.Fatal(first)
	}
	if got, err := s.RecordKalshiEvents(ctx, []KalshiEvent{first}); err != nil || got != (KalshiEventReceipt{Events: 1}) {
		t.Fatal(got, err)
	}
	if got, err := s.RecordKalshiEvents(ctx, []KalshiEvent{first}); err != nil || got != (KalshiEventReceipt{Unchanged: 1}) {
		t.Fatal(got, err)
	}
	later := testKalshiEvent(t, `{"event":{"event_ticker":"KXEV-1","series_ticker":"KXEV","mutually_exclusive":false,"fee_type_override":"quadratic","fee_multiplier_override":0.5}}`, at.Add(time.Second))
	if later.FeeType != "quadratic" || later.FeeMultiplier != "0.5" || later.MutuallyExclusive {
		t.Fatal(later)
	}
	if _, err := s.RecordKalshiEvents(ctx, []KalshiEvent{later}); err != nil {
		t.Fatal(err)
	}
	// Later observations are invisible to earlier reads.
	if _, ok, err := s.KalshiEventAsOf(ctx, "KXEV-1", at.Add(-time.Microsecond)); err != nil || ok {
		t.Fatal(ok, err)
	}
	if got, ok, err := s.KalshiEventAsOf(ctx, "KXEV-1", at.Add(500*time.Millisecond)); err != nil || !ok || got != first {
		t.Fatal(got, ok, err)
	}
	if got, ok, err := s.KalshiEventAsOf(ctx, "KXEV-1", later.ObservedAt); err != nil || !ok || got != later {
		t.Fatal(got, ok, err)
	}
	if _, ok, err := s.KalshiEventAsOf(ctx, "KXEV-2", later.ObservedAt); err != nil || ok {
		t.Fatal(ok, err)
	}
	// Changed content at a stored identity is refused, with its whole batch.
	changed := testKalshiEvent(t, `{"event":{"event_ticker":"KXEV-1","series_ticker":"KXEV","mutually_exclusive":true,"fee_type_override":"flat"}}`, at)
	fresh := testKalshiEvent(t, `{"event":{"event_ticker":"KXEV-3","series_ticker":"KXEV","mutually_exclusive":true}}`, at)
	if _, err := s.RecordKalshiEvents(ctx, []KalshiEvent{fresh, changed}); err == nil {
		t.Fatal("changed identity admitted")
	}
	if _, ok, err := s.KalshiEventAsOf(ctx, "KXEV-3", later.ObservedAt); err != nil || ok {
		t.Fatal("partial batch committed", ok, err)
	}
	// Stored fields must match the retained bytes, and the hash must match.
	lying := later
	lying.FeeMultiplier = "2"
	if _, err := s.RecordKalshiEvents(ctx, []KalshiEvent{lying}); err == nil {
		t.Fatal("fields that differ from the original admitted")
	}
	badHash := fresh
	badHash.SHA256 = first.SHA256
	if _, err := s.RecordKalshiEvents(ctx, []KalshiEvent{badHash}); err == nil {
		t.Fatal("wrong hash admitted")
	}
	if _, err := NewKalshiEvent(`{"event":{"event_ticker":"bad/ticker","series_ticker":"KXEV"}}`, "", at); err == nil {
		t.Fatal("invalid ticker admitted")
	}
}
