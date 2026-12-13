import { Ellipsis } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Row } from "@/table/pane";
import { useActions } from "./ActionsProvider";
import { actionTitle } from "./palette";
import type { Action } from "./types";

interface ActionMenuProps {
  actions: Action[];
  /** row is what the actions act on; the section's menu passes the selected row. */
  row?: Row;
  /** label names the button for screen readers, such as "Actions for Market scan". */
  label: string;
  /** text is shown beside the icon on wider screens. */
  text?: string;
}

/** ActionMenu lists actions under a button, so a touch screen reaches every
 * action that has a key. Each item shows its key. */
export function ActionMenu({ actions, row, label, text }: ActionMenuProps) {
  const { perform } = useActions();
  if (actions.length === 0) return null;
  // Not modal: a confirmation dialog can open as the menu closes.
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={text ? "sm" : "icon"} className={text ? undefined : "size-7"} aria-label={label} title={label}>
          <Ellipsis aria-hidden />
          {text && <span className="hidden sm:inline">{text}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((a) => (
          <DropdownMenuItem key={a.key} onSelect={() => perform(a, row)}>
            {actionTitle(a)}
            <DropdownMenuShortcut>{a.key}</DropdownMenuShortcut>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
