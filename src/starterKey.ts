// How whatever starts a server is known again: at the next click, among all that runs, and after a reload.
import type * as vscode from "vscode";
import { isServiceName } from "./composeFile";
import { fields } from "./fields";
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
/** The type of a task that only starts others. */
const COMPOUND = "$composite";
/** VS Code does not find them by their type. */
const UNTYPED = ["shell", "process", COMPOUND];
const LONGEST_NAME = 80;

/** Reads what a workspace or a task holds. Anybody may have written it, so whatever makes no sense is no key. */
export function readKey(value: unknown): StarterKey | undefined {
  const { task, type, service, file, folder } = fields(value);
  if (isText(task)) return { task, ...(isText(type) && { type }), ...(isText(folder) && { folder }) };
  return isText(service) && isServiceName(service) && isText(file) && isText(folder) ? { service, file, folder } : undefined;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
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

/** Whether a task only starts others. */
export function isCompound({ definition }: vscode.Task) {
  return definition.type === COMPOUND;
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
