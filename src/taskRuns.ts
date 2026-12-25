import * as vscode from "vscode";
import { fields } from "./fields";
import { keep } from "./kept";
import { needsOf } from "./needs";
import { failureOf, goesOn, isBusy, isThere, isWhole, isYetToStart, type Run } from "./run";
import { isAmong, isCompound, isSameStarter, keyOf, readKey, type StarterKey } from "./starterKey";
import type { Starter } from "./starters";
import { isRunning } from "./stop";
import { uptime } from "./uptime";

const KEPT = "harbour.runs";
const MOST_KEPT = 50;

/**
 * The runs of the tasks in this window, whoever has begun them. When VS Code restarts its extensions, as after an update of
 * one, the tasks go on, but nobody is told of them any more. So this keeps the numbers of all that run, and finds them again
 * by their terminals. When it loads the window again, VS Code ends most tasks and takes up the rest itself.
 */
export class TaskRuns {
  /** All that go on, and of every other task the last one. */
  private runs: Run[] = [];
  /** Those that were kept, as long as the terminals of their processes have not turned up. */
  private missed: Run[] = [];
  /** What was kept last, as text. */
  private kept: string;

  /** `onChange` runs whenever something has begun, ended or found its terminal. */
  constructor(private readonly context: vscode.ExtensionContext, private readonly onChange: () => void) {
    const kept = context.workspaceState?.get<unknown>(KEPT);
    for (const run of readRuns(kept)) (run.pid ? this.missed : this.runs).push(run);
    this.kept = JSON.stringify(kept ?? []);
    for (const execution of vscode.tasks.taskExecutions) this.runOf(execution, "earlier");
    context.subscriptions.push(
      vscode.tasks.onDidStartTask(({ execution }) => {
        Object.assign(this.runOf(execution), { hasBegun: true, began: uptime() });
        this.changed();
      }),
      vscode.tasks.onDidStartTaskProcess(({ execution, processId }) => this.launched(this.runOf(execution), processId)),
      vscode.tasks.onDidEndTaskProcess(({ execution, exitCode }) => {
        const run = this.known(execution);
        if (run) finish(run, exitCode);
      }),
      vscode.tasks.onDidEndTask(({ execution }) => {
        const run = this.known(execution);
        if (run) this.end(run);
      }),
      vscode.window.onDidOpenTerminal((terminal) => this.meet(terminal)),
      vscode.window.onDidCloseTerminal((terminal) => this.lose(terminal))
    );
    this.meetAll();
  }

  /** The run that tells most of a task: one that goes on, that of another one which is to start it, or else its last one. */
  of(key: StarterKey): Run | undefined {
    const runs = this.runs.filter((run) => isSameStarter(run.key, key));
    return runs.find((run) => run.rest === undefined) ?? this.runs.filter((run) => isYetToStart(run, key)).at(-1) ?? runs.at(-1);
  }

  /** The run of a task that is there already. */
  running(key: StarterKey): Run | undefined {
    return this.runs.find((run) => isSameStarter(run.key, key) && isBusy(run));
  }

  /** Has VS Code run a task, which counts as running from this moment on, unless all that it would start is there. */
  begin({ key, task }: Starter, onFailure: (err: Error) => void): Run {
    const run = this.add(key, "here", isCompound(task));
    this.settle();
    if (isWhole(run)) Object.assign(run, { ended: uptime(), began: Math.max(...run.parts.map(({ began }) => began)) });
    else {
      vscode.tasks.executeTask(task).then((execution) => { run.execution = execution; }, (err: Error) => {
        this.drop(run);
        onFailure(err);
      });
    }
    return run;
  }

  /** Takes note that somebody has looked at the ports once more. */
  look() {
    for (const run of this.runs) {
      // Of these nobody else tells.
      if (run.from === "kept" && isThere(run) && !isRunning(run.pid ?? null)) finish(run);
      run.looks = run.rest === undefined ? 0 : run.looks + 1;
    }
    this.settle();
    // A terminal can get its number later than its task.
    if (this.runs.some(({ looks, pid, terminal }) => looks < 3 && pid && !terminal)) this.meetAll();
  }

  /** Finds the run that VS Code speaks of. */
  private known(execution: vscode.TaskExecution): Run | undefined {
    const key = keyOf(execution.task);
    const run = this.runs.find((each) => each.execution === execution)
      ?? this.runs.find((each) => each.from === "here" && !each.execution && isSameStarter(each.key, key));
    if (run) run.execution = execution;
    return run;
  }

  /** The same, or takes note of one that somebody else has begun. */
  private runOf(execution: vscode.TaskExecution, from: "elsewhere" | "earlier" = "elsewhere"): Run {
    const { task } = execution;
    return this.known(execution) ?? Object.assign(this.add(keyOf(task), from, isCompound(task)), { execution });
  }

  /** What was kept of the same task is of no use from now on, but for its age and the number that VS Code has told only once. */
  private add(key: StarterKey, from: Run["from"], isCompound: boolean) {
    const isSame = (run: Run) => isSameStarter(run.key, key);
    const { at = Date.now(), began = uptime(), pid } = (from === "earlier" && this.missed.find(isSame)) || {};
    const run: Run = {
      key, at, began, pid, from, isCompound, ...needsOf(key), parts: [], looks: 0, hasBegun: from === "earlier" && !isCompound
    };
    this.missed = this.missed.filter((each) => !isSame(each));
    this.runs = [...this.runs.filter((each) => !isSame(each) || (each.from !== "kept" && isBusy(each))), run];
    return run;
  }

  private drop(run: Run) {
    this.runs = this.runs.filter((each) => each !== run);
    this.changed();
  }

  /** What VS Code could not launch has no number, whatever its types say. What an extension does by itself has one below zero. */
  private launched(run: Run, pid: number | undefined) {
    if (pid === undefined) run.isUnlaunched = true;
    else if (pid > 0) run.pid = pid;
    this.meetAll();
    this.changed();
  }

  /** A task that never began leaves nothing to tell, as when somebody closes a question of VS Code. */
  private end(run: Run) {
    run.ended = uptime();
    if (run.hasBegun || run.from === "earlier" || (run.isCompound && run.parts.length) || failureOf(run)) this.changed();
    else this.drop(run);
  }

  private meetAll() {
    for (const terminal of vscode.window.terminals) this.meet(terminal);
  }

  /** A terminal is known by the process in it. One that has served a task can serve another one after that. */
  private meet(terminal: vscode.Terminal) {
    terminal.processId.then((pid) => {
      if (pid === undefined) return;
      const isIn = (run: Run) => run.pid === pid;
      this.runs.push(...this.missed.filter(isIn));
      this.missed = this.missed.filter((run) => !isIn(run));
      const found = this.runs.filter(isIn);
      if (!found.length) return;
      for (const run of this.runs) if (run.terminal === terminal) delete run.terminal;
      for (const run of found) run.terminal = terminal;
      this.changed();
    }, (err) => console.error("[harbour] failed to look into a terminal", err));
  }

  private lose(terminal: vscode.Terminal) {
    for (const run of this.runs.filter((each) => each.terminal === terminal)) {
      delete run.terminal;
      // Nobody else tells of its end.
      if (run.from === "kept") finish(run, terminal.exitStatus?.code);
    }
    this.changed();
  }

  /** Finds out what has come to its end, and keeps what goes on. */
  private settle() {
    for (const run of this.runs) {
      run.parts = run.hasBegun ? [] : this.partsOf(run);
      run.rest = goesOn(run) ? undefined : run.rest ?? uptime();
    }
    const going = [...this.missed, ...this.runs.filter(({ rest }) => rest === undefined)]
      .map(({ key, at, pid }) => ({ starter: key, at, pid })).slice(-MOST_KEPT);
    const kept = JSON.stringify(going);
    if (kept !== this.kept) keep(this.context, KEPT, going);
    this.kept = kept;
  }

  private partsOf({ needs, starts, began }: Run) {
    const all = this.runs.filter(({ key, hasBegun, ended = Infinity }) => hasBegun && ended >= began && isAmong(key, needs));
    // One that others have waited for has done its work once they have begun, unless it was to be started for itself.
    return all.filter(({ key }) => isAmong(key, starts) || !all.some((other) => isAmong(key, other.needs)));
  }

  private changed() {
    this.settle();
    this.onChange();
  }
}

function finish(run: Run, code?: number) {
  Object.assign(run, { ended: uptime(), hasFailed: code !== 0, code });
}

/** Anybody may have written what was kept. A run from before the computer was started has ended, whoever has its number. */
function readRuns(kept: unknown): Run[] {
  const now = Date.now();
  return (Array.isArray(kept) ? kept : []).slice(0, MOST_KEPT).flatMap((entry: unknown): Run[] => {
    const { starter, at, pid } = fields(entry);
    const key = readKey(starter);
    if (!key || typeof at !== "number" || !(at <= now && now - at < uptime())) return [];
    const run = { key, at, began: uptime() - (now - at), from: "kept" as const, ...needsOf(key), parts: [], looks: 0 };
    // Of a task without a process only its parts are known.
    if (pid === undefined) return [{ ...run, isCompound: true }];
    const isProcess = typeof pid === "number" && Number.isInteger(pid) && pid > 0 && isRunning(pid);
    return isProcess ? [{ ...run, isCompound: false, hasBegun: true, pid }] : [];
  });
}
