CREATE TABLE IF NOT EXISTS mantik_kalshi_events (
  event_ticker text NOT NULL,
  observed_at timestamptz NOT NULL,
  series_ticker text NOT NULL,
  fee_type text NOT NULL,
  fee_multiplier text NOT NULL,
  mutually_exclusive boolean NOT NULL,
  original text NOT NULL,
  sha256 text NOT NULL,
  PRIMARY KEY(event_ticker, observed_at)
);
CREATE INDEX IF NOT EXISTS mantik_kalshi_events_asof ON mantik_kalshi_events(event_ticker, observed_at);
CREATE OR REPLACE FUNCTION mantik_kalshi_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Kalshi source records are append-only'; END; $$;
CREATE OR REPLACE FUNCTION mantik_kalshi_no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Kalshi source records cannot be truncated'; END; $$;
DROP TRIGGER IF EXISTS mantik_kalshi_events_append_only ON mantik_kalshi_events;
CREATE TRIGGER mantik_kalshi_events_append_only BEFORE UPDATE OR DELETE ON mantik_kalshi_events FOR EACH ROW EXECUTE FUNCTION mantik_kalshi_append_only();
DROP TRIGGER IF EXISTS mantik_kalshi_events_no_truncate ON mantik_kalshi_events;
CREATE TRIGGER mantik_kalshi_events_no_truncate BEFORE TRUNCATE ON mantik_kalshi_events EXECUTE FUNCTION mantik_kalshi_no_truncate();
