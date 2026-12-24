import * as vscode from "vscode";
import { readPort } from "./expected";
import { plainText } from "./text";

const KEY = "expectedPorts";
export const SETTING = `harbour.${KEY}`;
const EXAMPLE = '{"3000": "Web app"}';
export const LONGEST_NAME = 40;
/** More would fill the harbour, and all of them are compared with every scan. */
const MOST_PORTS = 50;
/** One message names only a few of them. */
const MOST_FAULTS = 50;

/** A port that a folder expects or, without one, any folder of the window. */
export interface Expectation {
  port: number;
  label: string;
  folder?: vscode.WorkspaceFolder;
}

/**
 * What the settings of this window expect, and what in them makes no sense. They can come with a stranger's repository,
 * so nothing but ports and short names gets out of them.
 */
export function readExpectations() {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const faults = new Set<string>();
  const read = (value: unknown, folder?: vscode.WorkspaceFolder) => {
    const where = folder && folders.length > 1 ? ` (${plainText(folder.name, LONGEST_NAME)})` : "";
    return readEntries(value, (fault) => { if (faults.size < MOST_FAULTS) faults.add(fault + where); });
  };
  const own = folders.flatMap((folder) =>
    [...read(inspect(folder)?.workspaceFolderValue, folder)].map(([port, label]) => ({ port, label, folder })));
  const named = new Set(own.map(({ port }) => port));
  // Without a folder there is no project that could expect anything.
  const { globalValue, workspaceValue } = (folders.length && inspect()) || {};
  const shared = [...new Map([...read(globalValue), ...read(workspaceValue)])]
    .filter(([port]) => !named.has(port)).map(([port, label]) => ({ port, label }));
  const all: Expectation[] = [...own, ...shared];
  if (all.length > MOST_PORTS) faults.add(`all after the first ${MOST_PORTS} ports`);
  const ports = all.slice(0, MOST_PORTS)
    .sort((a, b) => a.port - b.port || (a.folder?.name ?? "").localeCompare(b.folder?.name ?? ""));
  return { ports, faults: [...faults] };
}

function readEntries(value: unknown, tell: (fault: string) => void) {
  const entries = new Map<number, string>();
  if (value === undefined || value === null) return entries;
  if (!isTable(value)) {
    tell(`the value, which has to look like ${EXAMPLE}`);
    return entries;
  }
  for (const [key, name] of Object.entries(value)) {
    const port = readPort(key);
    if (port === undefined) tell(`"${plainText(key, 20)}" is not a port`);
    else if (typeof name !== "string") tell(`the name of ${port} is not text`);
    else entries.set(port, plainText(name, LONGEST_NAME));
  }
  return entries;
}

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The value at every level, for one folder or for the whole window. */
function inspect(folder?: vscode.WorkspaceFolder) {
  return vscode.workspace.getConfiguration("harbour", folder?.uri ?? null).inspect(KEY);
}

/** Adds ports with their names to the settings of a folder. Whatever stands there stays as it is. */
export async function addExpectations(folder: vscode.WorkspaceFolder, added: ReadonlyMap<number, string>) {
  const own = inspect(folder)?.workspaceFolderValue ?? {};
  if (!isTable(own)) throw new Error(`its value has to look like ${EXAMPLE} first`);
  const missing = [...added].filter(([port]) => typeof own[port] !== "string");
  await vscode.workspace.getConfiguration("harbour", folder.uri)
    .update(KEY, { ...own, ...Object.fromEntries(missing) }, vscode.ConfigurationTarget.WorkspaceFolder);
}

/** The folders of this window. Without one it says that there is no place for the setting. */
export function foldersOrHint() {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length) {
    vscode.window.showInformationMessage("Open a folder first. The ports that a project expects are kept in its settings.");
  }
  return folders;
}

/** Shows the setting where people can edit it as a table. */
export async function openSetting() {
  if (foldersOrHint().length) await vscode.commands.executeCommand("workbench.action.openWorkspaceSettings", SETTING);
}
