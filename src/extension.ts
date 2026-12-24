import * as vscode from "vscode";
import { Harbour } from "./harbour";
import { handleWebviewMessage } from "./messages";
import { findPort, stopProcess } from "./palette";
import { tidyUp } from "./tidy";
import { SIDEBAR_VIEW_ID } from "./views";

const OPEN_SIDEBAR_COMMAND = "harbour.openSidebar";

let harbour: Harbour | undefined;

export function activate(context: vscode.ExtensionContext) {
  const active = new Harbour(context, handleWebviewMessage);
  harbour = active;

  const statusBarItem = vscode.window.createStatusBarItem("port-harbour.open", vscode.StatusBarAlignment.Left, 90);
  statusBarItem.name = "Port Harbour";
  statusBarItem.text = "$(plug) Port Harbour";
  statusBarItem.tooltip = "Open Port Harbour";
  statusBarItem.command = OPEN_SIDEBAR_COMMAND;
  statusBarItem.show();

  context.subscriptions.push(
    vscode.commands.registerCommand("harbour.show", () => active.showPanel()),
    vscode.commands.registerCommand(OPEN_SIDEBAR_COMMAND, () => active.openSidebar()),
    vscode.commands.registerCommand("harbour.toggleMute", () => active.toggleMute()),
    vscode.commands.registerCommand("harbour.close", () => active.close()),
    vscode.commands.registerCommand("harbour.findPort", () => findPort(active)),
    vscode.commands.registerCommand("harbour.stopProcess", () => stopProcess(active)),
    vscode.commands.registerCommand("harbour.tidyUp", () => tidyUp(active)),
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration("harbour.docker")) active.applyDockerSetting();
    }),
    vscode.window.registerWebviewViewProvider(SIDEBAR_VIEW_ID, active.views, {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    statusBarItem
  );
}

export function deactivate() {
  harbour?.dispose();
  harbour = undefined;
}
