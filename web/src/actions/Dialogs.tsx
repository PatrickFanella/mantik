import { useId, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { appKeys, oneStock } from "./keys";
import type { Action, Ask, Confirmation } from "./types";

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
