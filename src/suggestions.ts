import * as path from "node:path";
import * as vscode from "vscode";
import { isComposeFile, portsInCompose } from "./composeFile";
import { LONGEST_NAME, SETTING, addExpectations, folderName, foldersOrHint, openSetting } from "./expectedSetting";
import type { Harbour } from "./harbour";
import { pickSeveral } from "./palette";
import { DEEPEST, readProject } from "./projectFiles";
import { counted, plainText } from "./text";
import { portsInPackage } from "./writtenPorts";

const LOOKUP_MS = 5000;
/** A file that names more is none of a project's usual ones. */
const MOST_IN_FILE = 100;

/** A port that the files of a folder name. */
interface Suggestion {
  port: number;
  label: string;
  folder: vscode.WorkspaceFolder;
  files: string[];
}

/** Lists the ports that the files of the open folders name, and expects from then on those that the user ticks. */
export async function suggestPorts({ expectations }: Harbour, answered?: () => void) {
  const folders = foldersOrHint();
  if (!folders.length) return;
  const { suggestions, isPartial } = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: "Looking for ports" }, () => suggestionsIn(folders)
  );
  const news = suggestions.filter(({ port, folder }) => !expectations.has(port, folder));
  if (!news.length) {
    const answer = await vscode.window.showInformationMessage(suggestions.length
      ? "Every port that the package scripts and Compose files name is expected already."
      : "No port was found in the package scripts and Compose files. You can write down in the settings which ones you expect.",
      "Open Setting");
    if (answer) await openSetting();
    return;
  }
  const picked = await pickSeveral(news.map(({ port, label, folder, files }) => ({
    label: String(port), detail: plainText(files.join(", ")), port, name: label, folder,
    description: [label, folderName(folder)].filter(Boolean).join(" · ")
  })), {
    title: "Suggest expected ports",
    placeHolder: `Choose the ports that you expect. They were read from package scripts and Compose files, up to ${DEEPEST} folders deep.`
      + (isPartial ? " Some files were left out." : ""),
    matchOnDescription: true, matchOnDetail: true
  }, answered);
  if (!picked.length) return;
  await expect(picked);
  answered?.();
}

async function expect(picked: readonly { port: number; name: string; folder: vscode.WorkspaceFolder }[]) {
  let added = 0;
  for (const folder of new Set(picked.map((item) => item.folder))) {
    const ports = new Map(picked.filter((item) => item.folder === folder).map(({ port, name }) => [port, name]));
    try {
      await addExpectations(folder, ports);
      added += ports.size;
    } catch (err) {
      // VS Code names the folder in it, and a stranger may have named that.
      vscode.window.showErrorMessage(`${SETTING} was not changed: ${plainText((err as Error).message, 500)}`);
    }
  }
  if (added) vscode.window.setStatusBarMessage(`Expecting ${counted(added, "more port")}`, 3000);
}

/** One for each port of a folder, in the order of their numbers. */
async function suggestionsIn(folders: readonly vscode.WorkspaceFolder[]) {
  const end = performance.now() + LOOKUP_MS;
  const all: Suggestion[] = [];
  let isPartial = false;
  for (const folder of folders) {
    // Only the disk of this computer is looked at.
    if (folder.uri.scheme !== "file") continue;
    const found = new Map<number, Suggestion>();
    const take = (file: string, text: string) => {
      const { dir, base } = path.posix.parse(file);
      const ports = base === "package.json" ? portsInPackage(text, path.posix.basename(dir) || folder.name) : portsInCompose(text);
      isPartial ||= ports.length > MOST_IN_FILE;
      for (const { port, label } of ports.slice(0, MOST_IN_FILE)) {
        const known = found.get(port);
        if (known) known.files.push(file);
        else found.set(port, { port, label: plainText(label, LONGEST_NAME), folder, files: [file] });
      }
    };
    if (await readProject(folder.uri.fsPath, (name) => name === "package.json" || isComposeFile(name), end, take)) isPartial = true;
    all.push(...found.values());
  }
  return { suggestions: all.sort((a, b) => a.port - b.port || a.folder.name.localeCompare(b.folder.name)), isPartial };
}
