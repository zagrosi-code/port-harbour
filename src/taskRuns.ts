import * as vscode from "vscode";
import { fields } from "./fields";
import { keep } from "./kept";
import { COMPOUND, isSameStarter, keyOf, readKey, starterName, type StarterKey } from "./starterKey";
import type { Starter } from "./starters";
import { isRunning } from "./stop";
import { uptime } from "./uptime";

const KEPT = "harbour.runs";
const MOST_KEPT = 50;

/** The process of a task, in a terminal of VS Code. */
interface Process {
  name: string;
  /** Missing if it could not begin. */
  pid?: number;
  /** Missing until it is found, and once it was closed or serves another task. */
  terminal?: vscode.Terminal;
  hasEnded?: boolean;
  /** Nobody knows it of a process that was stopped or could not begin. */
  code?: number;
}

/** One run of a task. */
export interface Run {
  readonly key: StarterKey;
  /** When it began, by the clock and by the uptime of the computer. */
  readonly at: number;
  readonly began: number;
  /**
   * Whether it was begun from here or by somebody else, ran before anybody could see it begin, or is from before a reload.
   * VS Code has forgotten the last ones as tasks.
   */
  readonly from: "here" | "elsewhere" | "earlier" | "reload";
  /** Whether it only starts others, and lasts as long as they do. */
  readonly isCompound: boolean;
  execution?: vscode.TaskExecution;
  hasBegun?: boolean;
  /** Whether VS Code has told its end, which for a compound can be long before that of its parts. */
  hasEnded?: boolean;
  own?: Process;
  /** The processes of the tasks that VS Code runs for it. */
  parts: Process[];
  /** Since when nothing of it runs any more, by the uptime, and how often somebody has looked at the ports since. */
  rest?: number;
  looks: number;
}

/**
 * The runs of the tasks in this window, whoever has begun them. A reload ends no process of a task, but VS Code forgets
 * what it was for. So this keeps the numbers of all that run, and finds them again by their terminals.
 */
export class TaskRuns {
  /** All that go on, and of every other task the last one. */
  private runs: Run[] = [];
  /** Those from before a reload, with the processes whose terminals have not come back yet. */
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
        this.runOf(execution).hasBegun = true;
        this.changed();
      }),
      vscode.tasks.onDidStartTaskProcess(({ execution, processId }) => this.begun(this.runOf(execution), processId)),
      vscode.tasks.onDidEndTaskProcess(({ execution, exitCode }) => {
        const run = this.runOf(execution);
        run.own ??= { name: starterName(run.key) };
        Object.assign(run.own, { hasEnded: true, code: exitCode });
      }),
      vscode.tasks.onDidEndTask(({ execution }) => this.end(this.runOf(execution))),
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
      if (run.from === "reload") {
        for (const part of run.parts) part.hasEnded ||= !isRunning(part.pid ?? null);
      }
      run.looks = run.rest === undefined ? 0 : run.looks + 1;
    }
    this.settle();
    // A terminal can get its number later than its task.
    if (this.runs.some((run) => run.looks < 3 && processesOf(run).some(({ terminal }) => !terminal))) this.meetAll();
  }

  /** Finds the run that VS Code speaks of, or takes note of one that somebody else has begun. */
  private runOf(execution: vscode.TaskExecution, from: "elsewhere" | "earlier" = "elsewhere"): Run {
    const key = keyOf(execution.task);
    const run = this.runs.find((each) => each.execution === execution)
      ?? this.runs.find((each) => each.from === "here" && !each.execution && !each.hasEnded && isSameStarter(each.key, key))
      ?? this.add(key, from, isCompound(execution.task));
    run.execution = execution;
    return run;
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

  private begun(run: Run, pid: number) {
    const own: Process = { name: starterName(run.key), pid };
    run.own = own;
    // Whatever VS Code starts by itself is for a task that waits for it.
    for (const each of run.from === "here" ? [] : this.runs) {
      const waits = (each.isCompound || !each.hasBegun) && !each.hasEnded;
      if (waits && each !== run && (each.from === "here" || each.from === "elsewhere")) each.parts.push(own);
    }
    // Some tasks are taken up again after a reload, and then they are no strangers any more.
    this.runs = this.runs.filter(({ from, parts }) => from !== "reload" || !parts.some((part) => part.pid === pid));
    this.missed = this.missed.filter(({ parts }) => !parts.some((part) => part.pid === pid));
    this.meetAll();
    this.changed();
  }

  /** A task that never began leaves nothing to tell, as when somebody closes a question of VS Code. */
  private end(run: Run) {
    run.hasEnded = true;
    if (run.hasBegun || run.own || run.isCompound || failureOf(run)) this.changed();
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

  /** Takes up what had this process before a reload, if that still runs. */
  private revive(pid: number) {
    for (const run of this.missed.filter(({ parts }) => parts.some((part) => part.pid === pid))) {
      const parts = run.parts.filter((part) => part.pid === pid);
      run.parts = run.parts.filter((part) => part.pid !== pid);
      const known = this.runs.find((each) => each.from === "reload" && each.at === run.at && isSameStarter(each.key, run.key));
      if (known) known.parts.push(...parts);
      else this.runs.push({ ...run, parts });
    }
    this.missed = this.missed.filter(({ parts }) => parts.length);
  }

  private lose(terminal: vscode.Terminal) {
    for (const run of this.runs) {
      for (const process of processesOf(run)) {
        if (process.terminal !== terminal) continue;
        delete process.terminal;
        // Nobody else tells the end of what VS Code has forgotten.
        if (run.from === "reload") Object.assign(process, { hasEnded: true, code: terminal.exitStatus?.code });
      }
    }
    this.changed();
  }

  /** Finds out what has come to its end, and keeps what goes on. */
  private settle() {
    for (const run of this.runs) {
      const goesOn = isBusy(run) || (run.isCompound && run.parts.some(({ hasEnded }) => !hasEnded));
      run.rest = goesOn ? undefined : run.rest ?? uptime();
    }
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

function isCompound({ definition }: vscode.Task) {
  return definition.type === COMPOUND;
}

/** Whether it is there twice if somebody starts it now. Of a compound, VS Code leaves out those parts that it knows. */
function isBusy({ from, hasEnded, parts }: Run) {
  return from === "reload" ? parts.some((part) => !part.hasEnded) : !hasEnded;
}

function processesOf({ own, parts }: Run) {
  return own ? [own] : parts;
}

/** What went wrong first, for all that can be told. */
export function failureOf(run: Run): Process | undefined {
  return processesOf(run).find(({ hasEnded, code }) => hasEnded && code !== 0);
}

/**
 * What has brought a run to its end and with which code, if anybody knows one. Whoever stops a task has VS Code close the
 * terminal with it, and that leaves no code.
 */
export function resultOf(run: Run) {
  const failure = failureOf(run);
  if (failure) return { by: failure.name, code: failure.code, isStopped: failure.code === undefined && !failure.terminal };
  return { by: starterName(run.key), code: processesOf(run).length ? 0 : undefined, isStopped: false };
}

/** Where the user can read most of a run: that of what has failed, of what goes on, or any. */
export function terminalOf(run: Run): vscode.Terminal | undefined {
  const all = processesOf(run);
  return [failureOf(run), ...all.filter(({ hasEnded }) => !hasEnded), ...all].find((process) => process?.terminal)?.terminal;
}

/** Anybody may have written what was kept. A run from before the computer was started has ended, whoever has its number. */
function readRuns(kept: unknown): Run[] {
  const now = Date.now();
  return (Array.isArray(kept) ? kept : []).slice(0, MOST_KEPT).flatMap((entry: unknown) => {
    const { starter, at, processes } = fields(entry);
    const key = readKey(starter);
    if (!key || typeof at !== "number" || !(at <= now && now - at < uptime()) || !Array.isArray(processes)) return [];
    const parts = processes.flatMap((process: unknown): Process[] => {
      const { name, pid } = fields(process);
      return typeof name === "string" && typeof pid === "number" && Number.isInteger(pid) && pid > 0 && isRunning(pid) ? [{ name, pid }] : [];
    });
    return parts.length ? [{ key, at, began: uptime() - (now - at), from: "reload" as const, isCompound: true, parts, looks: 0 }] : [];
  });
}
