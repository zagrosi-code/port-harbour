// One run of a task: how far it is, how it has ended, and where that can be read.
import * as vscode from "vscode";
import type { TaskEnd } from "./expected";
import { needsOf, type Needs } from "./needs";
import { isAmong, starterName, type StarterKey } from "./starterKey";
import { uptime } from "./uptime";

/** VS Code begins a task, or the next one of those that another one needs, within this time, unless it asks the user something. */
const SOON_MS = 15_000;

/** All times but one are by the uptime of the computer. */
export interface Run extends Needs {
  readonly key: StarterKey;
  /** When it was started, by the clock. */
  readonly at: number;
  /** When VS Code has begun it or, until then, when it was started. */
  began: number;
  /**
   * Whether it was begun from here or by somebody else, ran before anybody could see it begin, or is kept from before VS
   * Code restarted its extensions. Of the last ones it tells nothing, not even their ends.
   */
  readonly from: "here" | "elsewhere" | "earlier" | "kept";
  /** Whether it only starts others, and lasts as long as they do. */
  readonly isCompound: boolean;
  execution?: vscode.TaskExecution;
  /** Whether VS Code has begun the task itself. A compound has nothing to begin. */
  hasBegun?: boolean;
  /** The number of its process. Missing until it is known, and if an extension does the work of the task by itself. */
  pid?: number;
  /** Missing until it is found, and once it was closed or serves another task. */
  terminal?: vscode.Terminal;
  /** When its end was told, which for a compound can be long before that of its parts. */
  ended?: number;
  /** Whether its process has ended with anything but 0. */
  hasFailed?: boolean;
  /** Nobody knows it of a process that was stopped or never began. */
  code?: number;
  /** Whether VS Code could not launch it. A terminal says why, but nobody can tell which one. */
  isUnlaunched?: boolean;
  /**
   * What stands for a task that has not begun itself: the runs of those that it needs, whoever has begun them. What has ended
   * before this one was started does not count.
   */
  parts: readonly Run[];
  /** Since when nothing of it runs any more, and how often somebody has looked at the ports since. */
  rest?: number;
  looks: number;
}

/** Whether a task runs itself. */
export function isThere({ hasBegun, ended }: Run) {
  return hasBegun === true && ended === undefined;
}

/** Whether anything of it runs, or may begin at any moment. After one of its parts has failed, nothing else begins. */
export function goesOn(run: Run) {
  const { from, hasBegun, ended, parts } = run;
  if (hasBegun) return isThere(run);
  if (failureOf(run)) return false;
  return parts.some(isThere) || (ended === undefined && (from === "earlier" || (from === "here" && hasNews(run))));
}

/**
 * Whether there would be nothing left to start. By now somebody can have written down more for a compound than it has begun. Any
 * other task waits for certain as long as one that it needs has work to do, and one in the background has none that ends.
 */
export function isBusy(run: Run) {
  if (run.isCompound) return isWhole({ ...run, ...needsOf(run.key) });
  const isAtWork = (part: Run) => isThere(part) && !part.execution?.task.isBackground;
  return isThere(run) || (!failureOf(run) && run.parts.some(isAtWork));
}

/** Whether a compound has all that it starts. VS Code leaves out what runs, so there would be nothing left to start. */
export function isWhole({ isCompound, starts, parts }: Run) {
  const there = parts.filter(isThere).map(({ key }) => key);
  return isCompound && starts.length > 0 && starts.every((key) => isAmong(key, there));
}

/** Whether it was to start a task that it needs, and has not done so yet. */
export function isYetToStart({ from, hasBegun, ended, needs, parts }: Run, key: StarterKey) {
  return from === "here" && !hasBegun && ended === undefined && isAmong(key, needs) && !isAmong(key, parts.map((part) => part.key));
}

/**
 * Whether nobody can tell if it will ever begin. VS Code may wait for an answer of the user. It may also have called it off,
 * as for want of a setting, and then it tells the user why, but no extension.
 */
export function isInDoubt(run: Run) {
  return run.rest !== undefined && run.ended === undefined && !failureOf(run);
}

/** Whether it was started just now, or something that it needs has just ended. */
function hasNews({ began, parts }: Run) {
  return uptime() - Math.max(began, ...parts.map(({ ended = 0 }) => ended)) < SOON_MS;
}

/** When the last of it has begun. */
export function lastBegun({ began, parts }: Run) {
  return Math.max(began, ...parts.map((part) => part.began));
}

/** Whether VS Code is about to show its terminal. */
export function isFresh(run: Run) {
  return run.from !== "earlier" && uptime() - lastBegun(run) < SOON_MS;
}

/** What does the work of it, or has done so. */
function workersOf(run: Run): readonly Run[] {
  return run.hasBegun ? [run] : run.parts;
}

/** What went wrong first, for all that can be told. */
export function failureOf(run: Run): Run | undefined {
  return workersOf(run).filter(({ hasFailed }) => hasFailed).sort((a, b) => (a.ended ?? 0) - (b.ended ?? 0)).at(0);
}

/**
 * What has brought a run to its end, and whether somebody has stopped it. Whoever does so has VS Code close the terminal
 * with it, and that leaves no code.
 */
export function resultOf(run: Run): { end: TaskEnd; isStopped: boolean } {
  const failure = failureOf(run);
  if (!failure) {
    const isKnown = workersOf(run).some(({ code }) => code === 0);
    return { end: { by: starterName(run.key), ...(isKnown && { code: 0 }) }, isStopped: false };
  }
  const { key, code, isUnlaunched, terminal } = failure;
  const by = starterName(key);
  if (isUnlaunched) return { end: { by, isUnlaunched }, isStopped: false };
  return { end: { by, ...(code !== undefined && { code }) }, isStopped: code === undefined && !terminal };
}

/** Where the user can read most of a run: that of what has failed, of what goes on, or any. */
export function terminalOf(run: Run): vscode.Terminal | undefined {
  const all = workersOf(run);
  return [failureOf(run), ...all.filter(isThere), ...all].find((worker) => worker?.terminal)?.terminal;
}

/** Whether there is a way to what a run says. */
export function canShow(run: Run) {
  return run.rest === undefined || terminalOf(run) !== undefined || failureOf(run)?.isUnlaunched === true;
}

/**
 * Leads to the terminal of a run, or to the one that it had `before` another task took that over. If nobody can tell which
 * one it is, VS Code lists all that runs, or shows the terminal that it has shown last, which is the one of a program that it
 * could not launch.
 */
export async function showRun(run: Run, before?: vscode.Terminal) {
  const terminal = failureOf(run)?.isUnlaunched ? undefined : terminalOf(run) ?? (before?.exitStatus ? undefined : before);
  if (terminal) terminal.show();
  else if (run.rest === undefined) await vscode.commands.executeCommand("workbench.action.tasks.showTasks");
  else if (canShow(run)) await vscode.commands.executeCommand("workbench.action.terminal.focus");
}
