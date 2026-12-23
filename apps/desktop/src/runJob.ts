import { api, onMiseFinished, onMiseOutput, type ActivityEntry, type MiseAction, type OutputEvent } from "./api";

export interface JobResult {
  ok: boolean;
  cancelled: boolean;
  /** Why it couldn't run, when it didn't get as far as printing anything. */
  error: string | null;
}

/** Runs an action and waits for it. `onStart` gets the job id, to cancel it. */
export async function runJob(
  action: MiseAction,
  onLine: (text: string) => void,
  onStart: (jobId: number) => void,
): Promise<JobResult> {
  // A job can print, or even finish, before `run` has returned its id.
  const output: OutputEvent[] = [];
  const ended: ActivityEntry[] = [];
  let id: number | null = null;
  let finish: (entry: ActivityEntry) => void = () => undefined;
  const done = new Promise<ActivityEntry>((resolve) => (finish = resolve));
  const stops = await Promise.all([
    onMiseOutput((event) => {
      if (id === null) output.push(event);
      else if (event.jobId === id) onLine(event.text);
    }),
    onMiseFinished((entry) => {
      if (id === null) ended.push(entry);
      else if (entry.id === id) finish(entry);
    }),
  ]);
  try {
    id = await api.run(action);
    onStart(id);
    for (const event of output) if (event.jobId === id) onLine(event.text);
    const early = ended.find((entry) => entry.id === id);
    if (early) finish(early);
    const entry = await done;
    return { ok: !!entry.outcome?.success, cancelled: !!entry.outcome?.cancelled, error: entry.error };
  } catch (reason) {
    return { ok: false, cancelled: false, error: (reason as Error).message };
  } finally {
    stops.forEach((stop) => stop());
  }
}
