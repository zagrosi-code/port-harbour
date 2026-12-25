import * as vscode from "vscode";
import { fields } from "./fields";
import { keep } from "./kept";
import { failureOf, goesOn, isBusy, isExpecting, processesOf, terminalOf, type Process, type Run } from "./run";
import { isCompound, isSameStarter, keyOf, readKey, starterName, type StarterKey } from "./starterKey";
import type { Starter } from "./starters";
import { isRunning } from "./stop";
import { plainText } from "./text";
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
  /** Those that were kept, with the processes whose terminals have not turned up yet. */
  private missed: Run[];
  /** What was kept last, as text. */
  private kept: string;

  /** `onChange` runs whenever something has begun, ended or found its terminal. */
  constructor(private readonly context: vscode.ExtensionContext, private readonly onChange: () => void) {
    const kept = context.workspaceState?.get<unknown>(KEPT);
    this.missed = readRuns(kept);
    this.kept = JSON.stringify(kept ?? []);
    for (const execution of vscode.tasks.taskExecutions) this.runOf(execution, "earlier");
    context.subscriptions.push(
      vscode.tasks.onDidStartTask(({ execution }) => {
        Object.assign(this.runOf(execution), { hasBegun: true, began: uptime() });
        this.changed();
      }),
      vscode.tasks.onDidStartTaskProcess(({ execution, processId }) => this.begun(this.runOf(execution), processId)),
      vscode.tasks.onDidEndTaskProcess(({ execution, exitCode }) => {
        const run = this.known(execution);
        if (run) finish(run.own ??= processOf(run), exitCode);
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

  /** The run that tells most of a task: one that goes on, or else the last one. */
  of(key: StarterKey): Run | undefined {
    const runs = this.runs.filter((run) => isSameStarter(run.key, key));
    return runs.find((run) => run.rest === undefined) ?? runs.at(-1);
  }

  /** The run of a task that would be there twice if it was started now, at best one whose terminal is known. */
  running(key: StarterKey): Run | undefined {
    const runs = this.runs.filter((run) => isSameStarter(run.key, key) && isBusy(run));
    return runs.find(terminalOf) ?? runs[0];
  }

  /** Has VS Code run a task, which counts as running from this moment on. */
  begin({ key, task }: Starter, onFailure: (err: Error) => void) {
    const run = this.add(key, "here", isCompound(task));
    vscode.tasks.executeTask(task).then((execution) => { run.execution = execution; }, (err: Error) => {
      this.drop(run);
      onFailure(err);
    });
  }

  /** Takes note that somebody has looked at the ports once more. */
  look() {
    for (const run of this.runs) {
      if (run.from === "kept") {
        for (const part of run.parts) if (!part.hasEnded && !isRunning(part.pid ?? null)) finish(part);
      }
      run.looks = run.rest === undefined ? 0 : run.looks + 1;
    }
    this.settle();
    // A terminal can get its number later than its task.
    if (this.runs.some((run) => run.looks < 3 && processesOf(run).some(({ terminal }) => !terminal))) this.meetAll();
  }

  /** Finds the run that VS Code speaks of. */
  private known(execution: vscode.TaskExecution): Run | undefined {
    const key = keyOf(execution.task);
    const run = this.runs.find((each) => each.execution === execution)
      ?? this.runs.find((each) => each.from === "here" && !each.execution && !each.hasEnded && isSameStarter(each.key, key));
    if (run) run.execution = execution;
    return run;
  }

  /** The same, or takes note of one that somebody else has begun. */
  private runOf(execution: vscode.TaskExecution, from: "elsewhere" | "earlier" = "elsewhere"): Run {
    const { task } = execution;
    return this.known(execution) ?? Object.assign(this.add(keyOf(task), from, isCompound(task)), { execution });
  }

  private add(key: StarterKey, from: Run["from"], isCompound: boolean) {
    const past = this.runs.filter((run) => isSameStarter(run.key, key) && !isBusy(run));
    // VS Code leaves out the parts that still run.
    const parts = past.flatMap((run) => run.parts.filter(({ hasEnded }) => !hasEnded));
    const run: Run = { key, at: Date.now(), began: uptime(), from, isCompound, parts, looks: 0 };
    this.runs = [...this.runs.filter((each) => !past.includes(each)), run];
    return run;
  }

  private drop(run: Run) {
    this.runs = this.runs.filter((each) => each !== run);
    this.changed();
  }

  /**
   * A program that VS Code could not launch has no number, whatever its types say. What an extension does by itself has one
   * below zero.
   */
  private begun(run: Run, pid: number | undefined) {
    const own: Process = { ...processOf(run), ...(pid === undefined ? { neverBegan: true } : pid > 0 && { pid }) };
    run.own = own;
    // Nobody tells whether VS Code has started it for another task, or somebody by hand.
    if (run.from !== "here") for (const each of this.runs.filter(isExpecting)) each.parts.push(own);
    // VS Code can take up again what was kept, and tells of it from then on.
    this.runs = this.runs.filter(({ from, parts }) => from !== "kept" || !parts.some((part) => part.pid === pid));
    this.missed = this.missed.filter(({ parts }) => !parts.some((part) => part.pid === pid));
    this.meetAll();
    this.changed();
  }

  /** A task that never began leaves nothing to tell, as when somebody closes a question of VS Code. */
  private end(run: Run) {
    run.hasEnded = true;
    const hasParts = run.isCompound && run.parts.length > 0;
    if (run.hasBegun || run.from === "earlier" || hasParts || failureOf(run)) this.changed();
    else this.drop(run);
  }

  private meetAll() {
    for (const terminal of vscode.window.terminals) this.meet(terminal);
  }

  /** A terminal is known by the process in it. One that has served a task can serve another one after that. */
  private meet(terminal: vscode.Terminal) {
    terminal.processId.then((pid) => {
      if (pid === undefined) return;
      this.revive(pid);
      const all = this.runs.flatMap(processesOf);
      const found = all.filter((process) => process.pid === pid);
      if (!found.length || found.every((process) => process.terminal === terminal)) return;
      for (const process of all) if (process.terminal === terminal) delete process.terminal;
      for (const process of found) process.terminal = terminal;
      this.changed();
    }, (err) => console.error("[harbour] failed to look into a terminal", err));
  }

  /** Takes up what was kept with this process. */
  private revive(pid: number) {
    for (const run of this.missed.filter(({ parts }) => parts.some((part) => part.pid === pid))) {
      const parts = run.parts.filter((part) => part.pid === pid);
      run.parts = run.parts.filter((part) => part.pid !== pid);
      const same = this.runs.filter((each) => isSameStarter(each.key, run.key));
      // VS Code has taken it up already and tells of it, but its process began before anybody listened.
      const retaken = same.find(({ from, isCompound, own }) => from === "earlier" && !isCompound && !own);
      const revived = same.find(({ from, at }) => from === "kept" && at === run.at);
      if (retaken) retaken.own = parts[0];
      else if (revived) revived.parts.push(...parts);
      else this.runs.push({ ...run, parts });
    }
    this.missed = this.missed.filter(({ parts }) => parts.length);
  }

  private lose(terminal: vscode.Terminal) {
    for (const run of this.runs) {
      for (const process of processesOf(run)) {
        if (process.terminal !== terminal) continue;
        delete process.terminal;
        // Nobody else tells of its end.
        if (run.from === "kept") finish(process, terminal.exitStatus?.code);
      }
    }
    this.changed();
  }

  /** Finds out what has come to its end, and keeps what goes on. */
  private settle() {
    for (const run of this.runs) run.rest = goesOn(run) ? undefined : run.rest ?? uptime();
    const going = [...this.missed, ...this.runs].map((run) => ({
      starter: run.key, at: run.at, processes: processesOf(run).filter(({ hasEnded }) => !hasEnded).map(({ name, pid }) => ({ name, pid }))
    })).filter(({ processes }) => processes.length).slice(-MOST_KEPT);
    const kept = JSON.stringify(going);
    if (kept !== this.kept) keep(this.context, KEPT, going);
    this.kept = kept;
  }

  private changed() {
    this.settle();
    this.onChange();
  }
}

/** The process of a task that begins now. */
function processOf({ key, execution }: Run): Process {
  return { name: starterName(key), at: uptime(), isBackground: execution?.task.isBackground };
}

function finish(process: Process, code?: number) {
  Object.assign(process, { hasEnded: true, code, at: uptime() });
}

/** Anybody may have written what was kept. A run from before the computer was started has ended, whoever has its number. */
function readRuns(kept: unknown): Run[] {
  const now = Date.now();
  return (Array.isArray(kept) ? kept : []).slice(0, MOST_KEPT).flatMap((entry: unknown) => {
    const { starter, at, processes } = fields(entry);
    const key = readKey(starter);
    if (!key || typeof at !== "number" || !(at <= now && now - at < uptime()) || !Array.isArray(processes)) return [];
    const began = uptime() - (now - at);
    const parts = processes.flatMap((process: unknown): Process[] => {
      const { name: written, pid } = fields(process);
      const name = plainText(written);
      return name && typeof pid === "number" && Number.isInteger(pid) && pid > 0 && isRunning(pid) ? [{ name, pid, at: began }] : [];
    });
    return parts.length ? [{ key, at, began, from: "kept" as const, isCompound: true, parts, looks: 0 }] : [];
  });
}
