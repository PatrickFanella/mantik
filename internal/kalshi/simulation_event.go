package kalshi

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"time"

	"git.subcult.tv/subculture-collective/mantik/internal/storage"
)

// EventObservation is a retained public event response and its acquisition
// clock. It is required for simulation because event fees may override series.
// FetchSimulationEvent captures the raw response in the private journal first.
type EventObservation struct {
	Ticker, Original, SHA256 string
	ObservedAt               time.Time
}

// FetchSimulationEvent reads public event metadata; it has no order capability.
func (c *Client) FetchSimulationEvent(ctx context.Context, ticker string) (EventObservation, error) {
	if !validTicker(ticker) || c.journal == nil {
		return EventObservation{}, errors.New("simulation event requires valid ticker and raw journal")
	}
	raw, at, err := c.fetch(ctx, "/events/"+url.PathEscape(ticker))
	if err != nil {
		return EventObservation{}, err
	}
	var wire struct {
		Event struct {
			Ticker string `json:"event_ticker"`
		} `json:"event"`
	}
	if json.Unmarshal(raw, &wire) != nil || wire.Event.Ticker != ticker {
		return EventObservation{}, errors.New("invalid event response")
	}
	return EventObservation{ticker, string(raw), digest(raw), at}, nil
}

// StorageRecord returns the observation as an append-only event record for
// storage.RecordKalshiEvents, with the fee terms and flags read from its bytes.
func (e EventObservation) StorageRecord() (storage.KalshiEvent, error) {
	v, err := storage.NewKalshiEvent(e.Original, e.SHA256, e.ObservedAt)
	if err == nil && v.EventTicker != e.Ticker {
		return storage.KalshiEvent{}, errors.New("event response does not match its ticker")
	}
	return v, err
}
