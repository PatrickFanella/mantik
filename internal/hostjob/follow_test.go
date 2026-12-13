package hostjob

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"
)

// bare is a job nothing runs, so a test decides when it writes and ends.
func bare() *Job { return &Job{done: make(chan struct{})} }

func (j *Job) finish(err error) {
	j.mu.Lock()
	j.ended, j.err = time.Now(), err
	j.wake()
	j.mu.Unlock()
	close(j.done)
}

func write(t *testing.T, j *Job, s string) {
	t.Helper()
	if _, err := j.Write([]byte(s)); err != nil {
		t.Fatal(err)
	}
}

func TestFollowSendsWhatChanged(t *testing.T) {
	j := bare()
	f := j.Follow()
	// The first step is a change even when nothing was printed.
	if s := f.Step(); !s.Changed || s.Update.From != 0 || s.Update.Lines == nil || len(s.Update.Lines) != 0 || s.Wait == nil || !s.Ended.IsZero() {
		t.Fatalf("first step %+v", s)
	}
	if s := f.Step(); s.Changed {
		t.Fatalf("nothing was written, yet %+v", s)
	}
	// A line that is not finished is sent, and sent again whole when it grows.
	write(t, j, "one\ntw")
	if s := f.Step(); !s.Changed || s.Update.From != 0 || !slices.Equal(s.Update.Lines, []string{"one", "tw"}) {
		t.Fatalf("%+v", s)
	}
	write(t, j, "o\n\033[31mred\033[0m\tx")
	if s := f.Step(); s.Update.From != 1 || !slices.Equal(s.Update.Lines, []string{"two", "red    x"}) {
		t.Fatalf("%+v", s)
	}
	// A carriage return redraws the line, as State shows it.
	write(t, j, "\n10%\r50%")
	write(t, j, "\r100%\n")
	if s := f.Step(); s.Update.From != 2 || !slices.Equal(s.Update.Lines, []string{"red    x", "100%"}) {
		t.Fatalf("%+v", s)
	}
	write(t, j, "last\n")
	j.finish(nil)
	s := f.Step()
	if s.Ended.IsZero() || s.Wait != nil || !s.Changed || s.Update.From != 4 || !slices.Equal(s.Update.Lines, []string{"last"}) {
		t.Fatalf("%+v", s)
	}
	// Every line the steps added makes the lines State returns.
	all, _, _ := j.State()
	if !slices.Equal(all, []string{"one", "two", "red    x", "100%", "last"}) {
		t.Fatalf("state %q", all)
	}
}

func TestFollowWaitClosesOnAWriteAndOnTheEnd(t *testing.T) {
	j := bare()
	f := j.Follow()
	s := f.Step()
	select {
	case <-s.Wait:
		t.Fatal("closed before anything happened")
	default:
	}
	write(t, j, "x\n")
	select {
	case <-s.Wait:
	case <-time.After(5 * time.Second):
		t.Fatal("a write did not close Wait")
	}
	s = f.Step()
	j.finish(ErrStopped)
	select {
	case <-s.Wait:
	case <-time.After(5 * time.Second):
		t.Fatal("the end did not close Wait")
	}
	if end := f.Step(); end.Ended.IsZero() || end.Err != ErrStopped || end.Changed {
		t.Fatalf("%+v", end)
	}
}

func TestFollowStartsOverWhenOutputWasDropped(t *testing.T) {
	j := bare()
	f := j.Follow()
	write(t, j, "first\nsecond\n")
	f.Step()
	// A reader that falls more than MaxOutput bytes behind loses lines. It
	// gets the newest ones, and From 0 tells it to drop what it holds.
	line := strings.Repeat("x", 1023) + "\n"
	for range MaxOutput/len(line) + 2 {
		write(t, j, line)
	}
	s := f.Step()
	if !s.Changed || s.Update.From != 0 || len(s.Update.Lines) < MaxOutput/len(line)-1 || slices.Contains(s.Update.Lines, "first") {
		t.Fatalf("from %d, %d lines", s.Update.From, len(s.Update.Lines))
	}
	// A reader that kept up sees no gap, however much was written in all.
	f = j.Follow()
	f.Step()
	for range 3 * MaxOutput / len(line) {
		write(t, j, line)
		if s := f.Step(); s.Update.From == 0 && len(s.Update.Lines) > 1 {
			t.Fatalf("a reader that kept up was reset: %d lines", len(s.Update.Lines))
		}
	}
}

func TestFollowARunningJob(t *testing.T) {
	r := NewRunner(context.Background())
	t.Cleanup(r.StopAll)
	j := sh(t, r, `echo one; sleep 0.2; echo two; sleep 0.2; printf 'three'`)
	f := j.Follow()
	var got []string
	for {
		s := f.Step()
		if s.Changed {
			got = append(got[:s.Update.From], s.Update.Lines...)
		}
		if !s.Ended.IsZero() {
			break
		}
		select {
		case <-s.Wait:
		case <-time.After(10 * time.Second):
			t.Fatal("no change in 10 seconds")
		}
	}
	if !slices.Equal(got, []string{"one", "two", "three"}) {
		t.Fatalf("%q", got)
	}
}
