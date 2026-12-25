// One run of a task: what it is made of, how it has ended, and where that can be read.
import * as vscode from "vscode";
import { starterName, type StarterKey } from "./starterKey";

/** The process of a task, in a terminal of VS Code. */
export interface Process {
  name: string;
  /** Missing if it could not begin. */
  pid?: number;
  /** Missing until it is found, and once it was closed or serves another task. */
  terminal?: vscode.Terminal;
  hasEnded?: boolean;
  /** Nobody knows it of a process that was stopped or could not begin. */
  code?: number;
}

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

/** Whether it is there twice if somebody starts it now. Of a compound, VS Code leaves out those parts that it knows. */
export function isBusy({ from, hasEnded, parts }: Run) {
  return from === "reload" ? parts.some((part) => !part.hasEnded) : !hasEnded;
}

export function processesOf({ own, parts }: Run) {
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

/** Whether there is a way to what a run says. */
export function canShow(run: Run) {
  return run.rest === undefined || terminalOf(run) !== undefined;
}

/** Leads to the terminal of a run. If nobody can tell which one that is, VS Code lists all that runs. */
export async function showRun(run: Run) {
  const terminal = terminalOf(run);
  if (terminal) terminal.show();
  else if (canShow(run)) await vscode.commands.executeCommand("workbench.action.tasks.showTasks");
}
