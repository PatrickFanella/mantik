// startJob: how any section starts a run on the host, as the terminal app's
// startJob does (internal/cli/tui_actions.go).
//
// An action reaches it as ctx.startJob(request, options) (web/src/actions/
// types.ts); ActionsProvider supplies the page's side. For example, System ›
// Services could restart a unit and read its list again afterwards with
//
//   run: (ctx) => ctx.startJob(
//     { kind: "systemctl", verb: "restart", unit: "mantik-supervisor.service" },
//     { reload: [["/api/services"]] },
//   )
//
// What it does:
//
//  1. POSTs the request to /api/jobs. A run the server refuses throws a
//     ServiceError with the server's reason, so a form can show it and stay
//     open.
//  2. When the server answers 409 (a command that can place or cancel paper
//     orders, or an action on a paper book), it shows the server's question,
//     warning and terms in the confirmation dialog. On yes it sends the
//     request again with confirmed: true, and for a book action the action
//     ID and pin it was shown; on no it resolves undefined and the page says
//     "Cancelled. Nothing was changed." Errors after the dialog are said at
//     the foot of the page, because the form that asked has closed.
//  3. Says "<title>… Its output is in Runs." With open, it shows Runs › Output
//     with the new run opened, as the terminal app's command form does.
//  4. Waits in the background for the run to end, says how it ended in the
//     terminal app's words (doneNotice), then reads the reload keys again, or
//     every query on screen when there are none, as the terminal app reloads
//     the open section after a run.
//
// It resolves the new run's id, or undefined when the owner said no.
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { Tone } from "@/table/pane";
import { doneNotice, NeedsYes, postJob, waitForJob, type Job, type JobRequest } from "./api";

/** StartOptions say what follows a start. */
export interface StartOptions {
  /** open shows Runs › Output with the new run opened. */
  open?: boolean;
  /** reload are the TanStack Query keys to read again once the run has
   * ended, such as ["/api/services"]: the section whose action started it
   * then shows what it changed. Without it, every query on screen is read
   * again. */
  reload?: QueryKey[];
}

/** JobHost is the page's side of a start. ActionsProvider gives it. */
export interface JobHost {
  say: (text: string, tone?: Tone) => void;
  /** confirm shows the confirmation dialog and resolves with the answer. */
  confirm: (c: { title: string; warning: string; terms?: string }) => Promise<boolean>;
  /** open shows Runs › Output with run id opened. */
  open: (id: number) => void;
  queryClient: QueryClient;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function startJob(request: JobRequest, options: StartOptions, host: JobHost): Promise<number | undefined> {
  let job: Job;
  try {
    job = await postJob(request);
  } catch (e) {
    if (!(e instanceof NeedsYes)) throw e;
    if (!(await host.confirm({ title: e.title, warning: e.warning, ...(e.terms ? { terms: e.terms } : {}) }))) return undefined;
    try {
      job = await postJob({ ...request, ...e.resend, confirmed: true });
    } catch (again) {
      host.say(message(again), "bad");
      return undefined;
    }
  }
  host.say(`${job.title}… Its output is in Runs.`);
  if (options.open) host.open(job.id);
  void waitForJob(job.id).then(
    (done) => {
      host.say(...doneNotice(done));
      if (!options.reload) void host.queryClient.invalidateQueries();
      for (const queryKey of options.reload ?? []) void host.queryClient.invalidateQueries({ queryKey });
    },
    () => {}, // the run can no longer be read, such as after mantik web restarted
  );
  return job.id;
}
