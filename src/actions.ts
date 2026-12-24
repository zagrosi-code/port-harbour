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

export async function openPage(address: string) {
  // A remote window forwards the port here. openExternal would resolve the result a second time.
  const url = await vscode.env.asExternalUri(vscode.Uri.parse(address));
  await vscode.commands.executeCommand("vscode.open", url);
}

function projectFolder({ project_root = "" }: SocketRow) {
  if (!fs.existsSync(project_root)) throw new Error(`${project_root} no longer exists`);
  return project_root;
}
