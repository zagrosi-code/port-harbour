// Which other tasks VS Code runs for one, by what its tasks.json says. Anybody may have written that, so the names in it are
// only compared with those of tasks that run.
import * as vscode from "vscode";
import { fields, isText } from "./fields";
import type { StarterKey } from "./starterKey";

/** Without those that only start others, for nobody is told when VS Code begins such a task. */
export interface Needs {
  /** All that VS Code runs for a task, however deep. */
  readonly needs: readonly StarterKey[];
  /** Those among them that it starts itself. The others are for these to start. */
  readonly starts: readonly StarterKey[];
}

/** What stands in tasks.json. */
interface Entry {
  /** The name that extensions hear. */
  task: string;
  /** Whether it only starts others. */
  isCompound: boolean;
  /** The names of those that it needs, as they stand there. */
  needs: string[];
}

/** Where tasks.json has what a task does on this system only. */
const SYSTEM = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "osx" : "linux";

export function needsOf(key: StarterKey): Needs {
  if ("service" in key) return { needs: [], starts: [] };
  const entries = readEntries(key.folder);
  const own = [...entries.values()].find(({ task }) => task === key.task);
  /** All that it leads to, by way of itself and of whatever `isWay` lets pass. */
  const follow = (isWay: (entry: Entry) => boolean) => {
    const names = new Set(own?.needs);
    // This goes on to whatever is added meanwhile, and a set has each name only once.
    for (const name of names) {
      const entry = entries.get(name);
      if (entry && isWay(entry)) for (const next of entry.needs) names.add(next);
    }
    return [...names].flatMap((name) => {
      const entry = entries.get(name);
      return entry?.isCompound ? [] : [{ task: entry?.task ?? name, folder: key.folder }];
    });
  };
  return { needs: follow(() => true), starts: follow(({ isCompound }) => isCompound) };
}

/** By the names that they have for one another. A folder's own count before all others, and without a folder those of the user. */
function readEntries(address?: string): Map<string, Entry> {
  const folder = vscode.workspace.workspaceFolders?.find(({ uri }) => uri.toString() === address);
  const found = vscode.workspace.getConfiguration("tasks", folder?.uri ?? null).inspect<unknown>("tasks");
  // Where only one folder is open, the window has the same file, and that does not count for the tasks of the user.
  return new Map([found?.workspaceValue, found?.globalValue, found?.workspaceFolderValue].flatMap(listed).flatMap((entry) => {
    const task = fields(entry);
    const { type, dependsOn, command = fields(task[SYSTEM]).command } = task;
    const named = namesOf(task);
    return named ? [[named.name, {
      task: named.task, needs: listed(dependsOn).flatMap((one) => namesOf(one)?.name ?? []),
      isCompound: command === undefined && (type === undefined || type === "shell" || type === "process")
    }]] : [];
  }));
}

/** What a task is called in tasks.json, by itself or by one that needs it. Without a label, extensions hear only its script. */
function namesOf(entry: unknown): { name: string; task: string } | undefined {
  const { label, taskName, type, script, task: work = script } = fields(entry);
  const own = [entry, label, taskName].find(isText);
  if (own !== undefined) return { name: own, task: own };
  return isText(work) ? { name: `${type}: ${work}`, task: work } : undefined;
}

function listed(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}
