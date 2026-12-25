import * as fs from "node:fs";
import * as vscode from "vscode";
import type { Harbour } from "./harbour";
import type { SocketRow } from "./listeners";
import { ACTION_LABELS, folderName, rowAddress, rowUrl, type RowRequest } from "./rows";

/** Runs one offered action. The row must come from the host's own scan, never from a message. */
export async function runRowAction(harbour: Harbour, { row, published, action }: RowRequest, answered?: () => void) {
  try {
    switch (action) {
      case "open":
        await openPage(rowUrl(row, published));
        break;
      case "copy": {
        const address = rowAddress(row);
        await vscode.env.clipboard.writeText(address);
        vscode.window.setStatusBarMessage(`Copied ${address}`, 3000);
        break;
      }
      case "folder":
        await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(projectFolder(row)), {
          forceNewWindow: true
        });
        break;
      case "terminal": {
        const cwd = projectFolder(row);
        vscode.window.createTerminal({ name: folderName(cwd), cwd }).show();
        break;
      }
      case "watch":
        harbour.lookout.watch(row);
        break;
      case "unwatch":
        harbour.lookout.end([row.port]);
        break;
      case "stop":
        await harbour.stopper.stop(row, answered);
        break;
      case "stopContainer":
        if (published) await harbour.quay.run(published.container, "stop", answered);
        break;
    }
  } catch (err) {
    vscode.window.showErrorMessage(`${ACTION_LABELS[action]} failed: ${(err as Error).message}`);
  }
}

/** Opens a page in the browser of the user, whose computer is another one if the window is remote. */
export async function openPage(address: string) {
  const { host, hostname } = new URL(address);
  // Of a remote computer, VS Code forwards only these two.
  if (vscode.env.remoteName && hostname !== "localhost" && hostname !== "127.0.0.1") {
    const answer = await vscode.window.showInformationMessage(
      `VS Code does not forward ${host} by itself. Forward it in the Ports view, or open it if your own computer can reach that address.`,
      "Open Anyway"
    );
    if (!answer) return;
  }
  // A remote window forwards the port here. openExternal would resolve the result a second time.
  const url = await vscode.env.asExternalUri(vscode.Uri.parse(address));
  await vscode.commands.executeCommand("vscode.open", url);
}

function projectFolder({ project_root = "" }: SocketRow) {
  if (!fs.existsSync(project_root)) throw new Error(`${project_root} no longer exists`);
  return project_root;
}
