// One run of a task: what it is made of, how it has ended, and where that can be read.
import * as vscode from "vscode";
import type { TaskEnd } from "./expected";
import { starterName, type StarterKey } from "./starterKey";
import { uptime } from "./uptime";

/** VS Code begins a task, or the next one of those that another one needs, within this time. */
const SOON_MS = 15_000;
/** It needs longer if it asks the user something first, or waits until a task in the background is ready. */
const LATER_MS = 120_000;

/** The process of a task, in a terminal of VS Code. */
export interface Process {
  name: string;
  /** When it began or, after that, when it ended, by the uptime of the computer. */
  at: number;
  /** Missing if it never began, if nobody saw it begin, and if an extension does the work of the task by itself. */
  pid?: number;
  /** Whether others wait until it is ready, and not for its end. */
  isBackground?: boolean;
  /** Whether VS Code could not launch it. A terminal says why, but nobody can tell which one. */
  neverBegan?: boolean;
  /** Missing until it is found, and once it was closed or serves another task. */
  terminal?: vscode.Terminal;
  hasEnded?: boolean;
  /** Nobody knows it of a process that was stopped or never began. */
  code?: number;
}

export interface Run {
  readonly key: StarterKey;
  /** When it was started, by the clock. */
  readonly at: number;
  /** When VS Code has begun it or, until then, when it was started. By the uptime of the computer. */
  began: number;
  /**
   * Whether it was begun from here or by somebody else, ran before anybody could see it begin, or is kept from before VS
   * Code restarted its extensions. Of the last ones it tells nothing, not even their ends.
   */
  readonly from: "here" | "elsewhere" | "earlier" | "kept";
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

/** Whether anything of it runs, or may begin at any moment. */
export function goesOn(run: Run) {
  const { from, isCompound, hasBegun, hasEnded, parts } = run;
  const hasLiving = parts.some((part) => !part.hasEnded);
  if (from === "kept" || hasEnded) return isCompound && hasLiving;
  return hasLiving || hasBegun || from !== "here" || hasNews(run, SOON_MS);
}

/** Whether it is there twice if somebody starts it now. Of a compound, VS Code starts only those parts that do not run. */
export function isBusy(run: Run) {
  if (run.from === "kept") return goesOn(run);
  return !run.hasEnded && goesOn(run) && !(run.isCompound && failureOf(run));
}

/**
 * Whether nobody can tell if it will ever begin. VS Code may wait for an answer of the user. It may also have called it off,
 * as for want of a setting, and then it tells the user why, but no extension.
 */
export function isInDoubt(run: Run) {
  const { from, hasBegun, hasEnded, rest } = run;
  return rest !== undefined && from === "here" && !hasBegun && !hasEnded && !failureOf(run);
}

/** Whether the next task that VS Code begins by itself can be one that this one needs. */
export function isExpecting(run: Run) {
  const { from, isCompound, hasBegun, hasEnded, parts } = run;
  const last = parts.at(-1);
  const isLater = last ? last.isBackground : isCompound;
  return from === "here" && !hasEnded && (isCompound || !hasBegun) && hasNews(run, isLater ? LATER_MS : SOON_MS);
}

/** Whether it was started within this time, or something of it has begun or ended. */
function hasNews({ began, parts }: Run, within: number) {
  return uptime() - Math.max(began, ...parts.map(({ at }) => at)) < within;
}

export function processesOf({ own, parts }: Run) {
  return own ? [own] : parts;
}

/** What went wrong first, for all that can be told. */
export function failureOf(run: Run): Process | undefined {
  return processesOf(run).filter(({ hasEnded, code }) => hasEnded && code !== 0).sort((a, b) => a.at - b.at).at(0);
}

/**
 * What has brought a run to its end, and whether somebody has stopped it. Whoever does so has VS Code close the terminal
 * with it, and that leaves no code.
 */
export function resultOf(run: Run): { end: TaskEnd; isStopped: boolean } {
  const failure = failureOf(run);
  if (!failure) return { end: { by: starterName(run.key), ...(processesOf(run).length > 0 && { code: 0 }) }, isStopped: false };
  const { name: by, code, neverBegan, terminal } = failure;
  if (neverBegan) return { end: { by, neverBegan }, isStopped: false };
  return { end: { by, ...(code !== undefined && { code }) }, isStopped: code === undefined && !terminal };
}

/** Where the user can read most of a run: that of what has failed, of what goes on, or any. */
export function terminalOf(run: Run): vscode.Terminal | undefined {
  const all = processesOf(run);
  return [failureOf(run), ...all.filter(({ hasEnded }) => !hasEnded), ...all].find((process) => process?.terminal)?.terminal;
}

/** Whether there is a way to what a run says. */
export function canShow(run: Run) {
  return run.rest === undefined || terminalOf(run) !== undefined || isUnlaunched(run);
}

/**
 * Leads to the terminal of a run. If nobody can tell which one that is, VS Code lists all that runs, or shows the terminal
 * that it has shown last, which is the one of a program that it could not launch.
 */
export async function showRun(run: Run) {
  const terminal = isUnlaunched(run) ? undefined : terminalOf(run);
  if (terminal) terminal.show();
  else if (run.rest === undefined) await vscode.commands.executeCommand("workbench.action.tasks.showTasks");
  else if (canShow(run)) await vscode.commands.executeCommand("workbench.action.terminal.focus");
}

function isUnlaunched(run: Run) {
  return failureOf(run)?.neverBegan === true;
}
