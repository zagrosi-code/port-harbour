import * as fs from "node:fs";
import * as vscode from "vscode";
import type { SocketRow } from "./listeners";
import { ACTION_LABELS, folderName, rowAddress, rowUrl, type RowAction } from "./rows";
import type { ProcessStopper } from "./stop";

/** Runs one offered action. The row must come from the host's own scan, never from a message. */
export async function runRowAction(row: SocketRow, action: RowAction, stopper: ProcessStopper) {
  try {
    switch (action) {
      case "open": {
        // A remote window forwards the port here. openExternal would resolve the result a second time.
        const url = await vscode.env.asExternalUri(vscode.Uri.parse(rowUrl(row)));
        await vscode.commands.executeCommand("vscode.open", url);
        break;
      }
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
      case "stop":
        await stopper.stop(row);
        break;
    }
  } catch (err) {
    vscode.window.showErrorMessage(`${ACTION_LABELS[action]} failed: ${(err as Error).message}`);
  }
}

function projectFolder(row: SocketRow) {
  // Windows reports long-path names, which terminals and windows do not accept.
  const folder = (row.project_root ?? "").replace(/^\\\\\?\\(UNC\\)?/, (_, share) => (share ? "\\\\" : ""));
  if (!fs.existsSync(folder)) throw new Error(`${folder} no longer exists`);
  return folder;
}
