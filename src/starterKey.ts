// How whatever starts a server is known again: at the next click, among all that runs, and after a reload.
import type * as vscode from "vscode";
import { isServiceName } from "./composeFile";
import { fields, isText } from "./fields";
import { plainText } from "./text";

/**
 * A task by the name that VS Code shows, which is all of it that outlives a session, or a service by its Compose file. The
 * folder is the address of the one that it belongs to. A task of the whole window has none.
 */
export type StarterKey =
  | { task: string; type?: string; folder?: string }
  | { service: string; file: string; folder: string };

/** The type of the tasks that Port Harbour makes for services. */
export const COMPOSE = "harbour-compose";
/** The types of whatever is written down with a command, or without one. VS Code does not find such tasks by their type. */
const UNTYPED = ["shell", "process", "$composite"];
const LONGEST_NAME = 80;

/** Reads what a workspace or a task holds. Anybody may have written it, so whatever makes no sense is no key. */
export function readKey(value: unknown): StarterKey | undefined {
  const { task, type, service, file, folder } = fields(value);
  if (isText(task)) return { task, ...(isText(type) && { type }), ...(isText(folder) && { folder }) };
  return isText(service) && isServiceName(service) && isText(file) && isText(folder) ? { service, file, folder } : undefined;
}

export function keyOf({ definition, name, scope, source }: vscode.Task): StarterKey {
  const service = definition.type === COMPOSE ? readKey(definition) : undefined;
  return service ?? {
    // Whatever stands in tasks.json goes by its name alone.
    task: source === "Workspace" ? name : `${source}: ${name}`,
    ...(!UNTYPED.includes(definition.type) && { type: definition.type }),
    ...(typeof scope === "object" && { folder: scope.uri.toString() })
  };
}

/** Whether a task has no command, so that it only starts others. */
export function isCompound({ definition, execution }: vscode.Task) {
  return !execution && UNTYPED.includes(definition.type);
}

/** For people, wherever a start is offered or told. */
export function starterName(key: StarterKey) {
  return plainText("service" in key ? `compose: ${key.service}` : key.task, LONGEST_NAME);
}

export function isSameStarter(a: StarterKey, b: StarterKey) {
  if (a.folder !== b.folder) return false;
  if ("service" in a) return "service" in b && a.service === b.service && a.file === b.file;
  return "task" in b && a.task === b.task;
}

export function isAmong(key: StarterKey, keys: readonly StarterKey[]) {
  return keys.some((each) => isSameStarter(each, key));
}
