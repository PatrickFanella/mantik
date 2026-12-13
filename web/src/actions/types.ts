import type { JobRequest } from "@/jobs/api";
import type { StartOptions } from "@/jobs/start";
import type { TableView } from "@/layout/search";
import type { Row, Tone } from "@/table/pane";

/** Destination is a page an action opens: a section, or a stock's page
 * (tab "stocks", section the symbol). */
export interface Destination {
  tab: string;
  section: string;
  search?: TableView;
}

/** Ask is a box with one text field, like the terminal app's one-field forms.
 * submit says what is wrong by returning a line, which keeps the box open; it
 * returns nothing when the text was taken. */
export interface Ask {
  title: string;
  intro?: string;
  label: string;
  placeholder?: string;
  submit: (text: string) => string | undefined;
}

/** ActionContext is what an action receives. */
export interface ActionContext {
  /** row is the row it acts on: the opened row, or the row whose menu was
   * used. It is undefined when there is none. */
  row?: Row;
  /** view is the open page's view from its URL, such as the paper book
   * Portfolio shows (?book=). */
  view?: TableView;
  /** say shows a line at the foot of the page, like the terminal app's status
   * line. */
  say: (text: string, tone?: Tone) => void;
  /** reload reads the open section again, as the terminal app's refresh
   * after an action does. */
  reload?: () => void;
  /** openRecords opens a service path in Records › Opened, as the terminal
   * app's openRecords does. */
  openRecords: (path: string) => void;
  /** go opens a page, as a link to it would. */
  go: (to: Destination) => void;
  /** ask shows a box that asks for one line of text. */
  ask: (form: Ask) => void;
  /** form shows a form of several fields, like the terminal app's
   * formOverlay. */
  form: (form: Form) => void;
  /** startJob starts a run on the host through mantik web and resolves its
   * id, or undefined when the owner said no to its warning. See
   * web/src/jobs/start.ts. */
  startJob: (request: JobRequest, options?: StartOptions) => Promise<number | undefined>;
  /** perform runs another action as its key would, after its own
   * confirmation. Runs › Start a run uses it for the runs that are another
   * section's key. */
  perform?: (action: Action) => void;
}

/** FormField is one field of a form: a text field, like the terminal app's
 * textField, or with options a list to pick from, like its choiceField. */
export interface FormField {
  label: string;
  /** hint is said under the field. */
  hint?: string;
  /** value is what the field starts with; a field with options starts with
   * the first without one. */
  value?: string;
  /** options turn the field into a choice among them, like the terminal
   * app's choiceField; value is then one of them. */
  options?: string[];
}

/** Form is what form shows: a title, an introduction and text fields. */
export interface Form {
  title: string;
  intro?: string;
  fields: FormField[];
  /** focus is the field that has the caret first; the first one when left
   * out. */
  focus?: number;
  /** submit gets the values in field order. It may throw to keep the form
   * open with the error shown, as the terminal app's form does; the form
   * closes when it resolves. */
  submit: (values: string[]) => void | Promise<void>;
}

/** Confirmation is what the dialog shows before an action runs. */
export interface Confirmation {
  /** title is the question, such as "Stop this run?". */
  title: string;
  /** warning says what the action changes. */
  warning: string;
  /** terms are the exact terms it sends, shown as written, such as "Paper
   * book trial-book, after change 12." */
  terms?: string;
}

/** Action is one of a section's keyed actions, like the terminal app's
 * tuiAction. */
export interface Action {
  /** key is the terminal app's key, named as Bubble Tea names it: "x",
   * "enter". */
  key: string;
  /** label is the terminal app's label, in lower case: "stop this run". */
  label: string;
  /** needsRow means it acts on a row and does nothing without one. */
  needsRow: boolean;
  /** confirm, when set, gives the dialog's text, and the action runs only
   * after the owner says yes. It may throw to refuse; the error is shown. It
   * may instead say why nothing happens, with ctx.say, and return nothing:
   * then there is no dialog and the action does not run. */
  confirm?: (ctx: ActionContext) => Confirmation | undefined;
  run: (ctx: ActionContext) => void | Promise<void>;
}
