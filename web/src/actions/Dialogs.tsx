import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { appKeys, oneStock } from "./keys";
import type { Action, Ask, Confirmation, Form } from "./types";

function KeyList({ keys }: { keys: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      {keys.map(([key, meaning]) => (
        <div key={key} className="contents">
          <dt className="font-mono whitespace-pre text-tone-label">{key}</dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}

/** KeysDialog is what ? shows: the app's keys, then the section's actions
 * under "On this page", as the terminal app's helpLines does. */
export function KeysDialog({ actions, onClose }: { actions: Action[]; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogTitle className="text-tone-title">Keys</DialogTitle>
        <KeyList keys={appKeys} />
        {actions.length > 0 && (
          <section aria-label="On this page" className="space-y-1">
            <h3 className="font-semibold text-tone-title">On this page</h3>
            <KeyList keys={actions.map((a) => [a.key, a.label])} />
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** StockDialog is what g shows: it asks for a symbol, as the terminal app's
 * "Go to a stock" form does, and refuses anything but one symbol. */
export function StockDialog({ onGo, onClose }: { onGo: (symbol: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const id = useId();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="text-tone-title">Go to a stock</DialogTitle>
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const read = oneStock(text);
            if ("error" in read) setError(read.error);
            else onGo(read.symbol);
          }}
        >
          <label htmlFor={id} className="font-semibold text-tone-label">
            Stock
          </label>
          <Input id={id} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={error !== undefined} value={text} onChange={(e) => setText(e.target.value)} />
          <DialogDescription>Its symbol, for example AAPL.</DialogDescription>
          {error && (
            <p role="alert" className="text-tone-bad">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit">Go</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** AskDialog asks for one line of text. The form's submit refuses a line by
 * returning what is wrong, which is shown and keeps the box open. */
export function AskDialog({ form, onClose }: { form: Ask; onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const id = useId();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="text-tone-title">{form.title}</DialogTitle>
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const problem = form.submit(text);
            if (problem) setError(problem);
            else onClose();
          }}
        >
          <label htmlFor={id} className="font-semibold text-tone-label">
            {form.label}
          </label>
          <Input
            id={id}
            className="font-mono"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={form.placeholder}
            aria-invalid={error !== undefined}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {form.intro && <DialogDescription>{form.intro}</DialogDescription>}
          {error && (
            <p role="alert" className="text-tone-bad">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit">Open</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface ConfirmProps {
  confirmation: Confirmation;
  onYes: () => void;
  onNo: () => void;
}

/** ConfirmDialog shows an action's warning and exact terms. As in the terminal
 * app, y says yes; No has the focus, so Enter, n, Esc and a tap outside all
 * say no. */
export function ConfirmDialog({ confirmation, onYes, onNo }: ConfirmProps) {
  const keys = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "y" || e.key === "Y") {
      e.preventDefault();
      onYes();
    } else if (e.key === "n" || e.key === "N") {
      e.preventDefault();
      onNo();
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onNo()}>
      <DialogContent role="alertdialog" showCloseButton={false} onKeyDown={keys}>
        <DialogTitle className="text-tone-title">{confirmation.title}</DialogTitle>
        <DialogDescription>{confirmation.warning}</DialogDescription>
        {confirmation.terms && <p className="rounded-md border bg-muted px-3 py-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">{confirmation.terms}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onNo}>
            No
          </Button>
          <Button onClick={onYes}>Yes</Button>
        </DialogFooter>
        <p className="text-xs text-tone-dim">y: yes · n or esc: no</p>
      </DialogContent>
    </Dialog>
  );
}

/** sentence writes an error as the terminal app writes to its reader:
 * capitalised, with a full stop (words.Sentence). */
function sentence(text: string): string {
  const t = text.trim();
  if (t === "") return t;
  const s = t[0].toUpperCase() + t.slice(1);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** FormDialog shows a Form, as the terminal app's formOverlay does: Enter in
 * a field moves to the next one and, in the last, submits; Esc cancels. A field
 * with choices is a list to pick from. While submit runs the form waits; an
 * error it throws is shown under the fields and the form stays open. */
export function FormDialog({ form, onDone, onClose }: { form: Form; onDone: () => void; onClose: () => void }) {
  const [values, setValues] = useState(() => form.fields.map((f) => f.value ?? f.choices?.[0] ?? ""));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const id = useId();
  const inputs = useRef<(HTMLInputElement | HTMLSelectElement | null)[]>([]);
  const last = form.fields.length - 1;
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await form.submit(values);
      onDone();
    } catch (e) {
      setError(sentence(e instanceof Error ? e.message : String(e)));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        {...(form.intro ? {} : { "aria-describedby": undefined })}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputs.current[form.focus ?? 0]?.focus();
        }}
      >
        <DialogTitle className="text-tone-title">{form.title}</DialogTitle>
        {form.intro && <DialogDescription>{form.intro}</DialogDescription>}
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void submit();
          }}
        >
          {form.fields.map((f, i) => (
            <div key={i} className="grid gap-1">
              <label htmlFor={`${id}-${i}`} className="font-semibold text-tone-label">
                {f.label}
              </label>
              {f.choices ? (
                <select
                  id={`${id}-${i}`}
                  ref={(el) => {
                    inputs.current[i] = el;
                  }}
                  aria-describedby={f.hint ? `${id}-${i}-hint` : undefined}
                  aria-invalid={error !== undefined}
                  value={values[i]}
                  onChange={(e) => setValues((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
                  onKeyDown={(e) => {
                    // A list does not send its form on Enter by itself.
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    if (i < last) inputs.current[i + 1]?.focus();
                    else if (!busy) void submit();
                  }}
                  className="h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2 py-1 font-mono text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                >
                  {f.choices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id={`${id}-${i}`}
                  ref={(el) => {
                    inputs.current[i] = el;
                  }}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-describedby={f.hint ? `${id}-${i}-hint` : undefined}
                  aria-invalid={error !== undefined}
                  value={values[i]}
                  onChange={(e) => setValues((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && i < last) {
                      e.preventDefault();
                      inputs.current[i + 1]?.focus();
                    }
                  }}
                  className="font-mono"
                />
              )}
              {f.hint && (
                <p id={`${id}-${i}-hint`} className="text-sm text-tone-dim [overflow-wrap:anywhere]">
                  {f.hint}
                </p>
              )}
            </div>
          ))}
          {error && (
            <p role="alert" className="text-tone-bad">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Go
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
