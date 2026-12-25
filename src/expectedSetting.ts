import { isUtf8 } from "node:buffer";
import { readFile, truncate, writeFile } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { readPort } from "./expected";
import { hasFields } from "./fields";
import { withEntries } from "./settingsText";
import { plainText } from "./text";

const KEY = "expectedPorts";
export const SETTING = `harbour.${KEY}`;
const EXAMPLE = '{"3000": "Web app"}';
/** Of a port, and of a folder that expects some. */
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
    const name = folder && folderName(folder);
    return readEntries(value, (fault) => { if (faults.size < MOST_FAULTS) faults.add(name ? `${fault} (${name})` : fault); });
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
  if (!hasFields(value)) {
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

/** The value at every level, for one folder or for the whole window. */
function inspect(folder?: vscode.WorkspaceFolder) {
  return vscode.workspace.getConfiguration("harbour", folder?.uri ?? null).inspect(KEY);
}

/** Adds ports with their names to the settings of a folder. Whatever stands there stays as it is. */
export async function addExpectations(folder: vscode.WorkspaceFolder, added: ReadonlyMap<number, string>) {
  if (await addToFile(folder, added)) return;
  const own = inspect(folder)?.workspaceFolderValue ?? {};
  if (!hasFields(own)) throw new Error(`its value has to look like ${EXAMPLE} first`);
  const missing = [...added].filter(([port]) => typeof own[port] !== "string");
  if (!missing.length) return;
  await vscode.workspace.getConfiguration("harbour", folder.uri)
    .update(KEY, { ...own, ...Object.fromEntries(missing) }, vscode.ConfigurationTarget.WorkspaceFolder);
}

/**
 * Adds ports to the entries that the settings file of a folder has. VS Code would write all of them anew, without their
 * comments. Where this is not possible it has to do so after all, or to say what is wrong with the file.
 */
async function addToFile(folder: vscode.WorkspaceFolder, added: ReadonlyMap<number, string>) {
  const file = path.join(folder.uri.fsPath, ".vscode", "settings.json");
  if (vscode.workspace.textDocuments.some(({ isDirty, uri }) => isDirty && uri.fsPath === file)) return false;
  const bytes = await readFile(file).catch(() => undefined);
  const text = bytes && isUtf8(bytes) ? withEntries(bytes.toString(), SETTING, added) : undefined;
  if (!bytes || text === undefined) return false;
  try {
    await overwrite(file, Buffer.from(text));
  } catch (err) {
    // A part of the new text may have got there.
    await overwrite(file, bytes);
    throw err;
  }
  return true;
}

/** Writes over what a file says, which can be a link. Emptied before that, it would stay empty on a full disk. */
async function overwrite(file: string, bytes: Uint8Array) {
  await writeFile(file, bytes, { flag: "r+" });
  // Somebody else may have made it longer meanwhile.
  await truncate(file, bytes.length);
}

/** What a folder is called where the window has several. The second one of a name is "app (2)", if no other is called that. */
export function folderName({ index }: vscode.WorkspaceFolder) {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length < 2) return "";
  const names: string[] = [];
  for (const folder of folders.slice(0, index + 1)) {
    const shown = plainText(folder.name, LONGEST_NAME);
    let name = shown;
    for (let nth = 2; names.includes(name); nth++) name = `${shown} (${nth})`;
    names.push(name);
  }
  return names[index];
}

/** The folders of this window. Without one it says that there is no place for the setting. */
export function foldersOrHint() {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length) {
    vscode.window.showInformationMessage("Open a folder first. The ports that a project expects are kept in its settings.");
  }
  return folders;
}

/** Shows the setting where people can edit it as a table. With several folders VS Code asks for one, as each has its own. */
export async function openSetting() {
  if (!foldersOrHint().length) return;
  const command = vscode.workspace.workspaceFile ? "openFolderSettings" : "openWorkspaceSettings";
  await vscode.commands.executeCommand(`workbench.action.${command}`, { query: SETTING });
}
