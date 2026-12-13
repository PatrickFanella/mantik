package hostjob

import (
	"strings"
	"time"
)

// A Follower reads a job's output as it grows, for a reader that cannot ask
// again every second, such as a server-sent event stream. It never polls: each
// Step says what changed and gives a channel that closes when something else
// does.
//
// The output is the lines State returns, kept in the reader's own list. A step
// does not send the whole output again. It names the first line that changed
// and the lines from there on, so a line that is still being written, or that
// a carriage return redraws, is sent again in full each time it grows.
//
// A job keeps only its newest MaxOutput bytes. A Follower that is slow enough
// to miss bytes that were dropped starts over from the oldest byte still kept:
// its next update has From 0, and the reader replaces everything it held. The
// first bytes after such a gap can be the middle of a line, as in State.
type Follower struct {
	job   *Job
	off   int64 // where the next update starts: after the last whole line sent
	end   int64 // how many bytes the job had written at the last update
	lines int   // whole lines sent since the output began or restarted
	sent  bool
}

// Update says how the reader's lines change: keep the first From lines, then
// add Lines.
type Update struct {
	From  int
	Lines []string
}

// Step is what a Follower found.
type Step struct {
	// Changed says Update is new. The first step is always Changed, even
	// before the job has printed anything.
	Changed bool
	Update  Update
	// Ended is when the job ended, and Err why it failed, as in Result. A step
	// with Ended set holds the job's last output; there is none after it.
	Ended time.Time
	Err   error
	// Wait closes when the job writes more or ends. It is nil after the end.
	Wait <-chan struct{}
}

// Follow returns a Follower that starts at the oldest output the job kept.
func (j *Job) Follow() *Follower { return &Follower{job: j} }

// Step reads what the job has printed since the last step. It does not block.
func (f *Follower) Step() Step {
	j := f.job
	j.mu.Lock()
	start := j.total - int64(len(j.output))
	from := f.off
	if from < start {
		from = start
		f.lines = 0
	}
	step := Step{Ended: j.ended, Err: j.err}
	if j.ended.IsZero() {
		if j.change == nil {
			j.change = make(chan struct{})
		}
		step.Wait = j.change
	}
	if f.sent && j.total == f.end && from == f.off {
		j.mu.Unlock()
		return step
	}
	text := string(j.output[from-start:]) // a copy: j.output is rewritten as it grows
	f.end = j.total
	j.mu.Unlock()

	whole := text[:strings.LastIndexByte(text, '\n')+1]
	partial := text[len(whole):]
	step.Changed = true
	step.Update = Update{From: f.lines, Lines: []string{}}
	if whole != "" {
		for line := range strings.SplitSeq(strings.TrimSuffix(whole, "\n"), "\n") {
			step.Update.Lines = append(step.Update.Lines, outputLine(line))
		}
	}
	f.lines += len(step.Update.Lines)
	f.off = from + int64(len(whole))
	if partial != "" {
		step.Update.Lines = append(step.Update.Lines, outputLine(partial))
	}
	f.sent = true
	return step
}
