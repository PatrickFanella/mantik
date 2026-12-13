import { useMemo, useState } from "react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { matchChoices, paletteChoices, type PaletteChoice } from "./palette";

interface PaletteProps {
  tab?: string;
  section?: string;
  onPick: (c: PaletteChoice) => void;
  onClose: () => void;
}

/** Palette is the terminal app's "What do you want to do?" box: type to find
 * a tab, a section or an action, then Enter or a tap runs it. */
export function Palette({ tab, section, onPick, onClose }: PaletteProps) {
  const [typed, setTyped] = useState("");
  const choices = useMemo(() => paletteChoices(tab, section), [tab, section]);
  const list = matchChoices(choices, typed);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="px-3 pt-3 pb-1 text-base text-tone-title">What do you want to do?</DialogTitle>
        <Command shouldFilter={false} label="What do you want to do?">
          <CommandInput value={typed} onValueChange={setTyped} placeholder="A tab, a section or an action" />
          <CommandList>
            <CommandEmpty>Nothing matches.</CommandEmpty>
            {list.map((c) => (
              <CommandItem key={c.id} value={c.id} onSelect={() => onPick(c)}>
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-xs text-tone-dim">{c.hint}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        <p className="border-t px-3 py-1.5 text-xs text-tone-dim">
          {list.length === 1 ? "1 choice" : `${list.length} choices`} · enter: go · esc: close
        </p>
      </DialogContent>
    </Dialog>
  );
}
