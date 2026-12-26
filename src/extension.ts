import * as vscode from "vscode";
import { leaveList } from "./errand";
import { SETTING } from "./expectedSetting";
import { Harbour } from "./harbour";
import { endWatches, watchPort } from "./lookout";
import { handleWebviewMessage } from "./messages";
import { findPort, stopProcess } from "./palette";
import { startExpected } from "./startPorts";
import { StatusBar } from "./statusBar";
import { suggestPorts } from "./suggestions";
import { tidyUp } from "./tidy";
import { SIDEBAR_VIEW_ID } from "./views";

const OPEN_SIDEBAR_COMMAND = "harbour.openSidebar";

let harbour: Harbour | undefined;

export function activate(context: vscode.ExtensionContext) {
  const statusBar = new StatusBar(OPEN_SIDEBAR_COMMAND);
  const active = new Harbour(context, statusBar, handleWebviewMessage);
  harbour = active;
  // Ports that were watched before a reload still are.
  active.tend();
  active.takeOver(true);
  // Other windows are to know what is open here, whether or not anybody looks at this harbour.
  void active.projects.lookUp();

  context.subscriptions.push(
    vscode.commands.registerCommand("harbour.show", () => active.showPanel()),
    vscode.commands.registerCommand(OPEN_SIDEBAR_COMMAND, () => active.openSidebar()),
    vscode.commands.registerCommand("harbour.toggleMute", () => active.toggleMute()),
    vscode.commands.registerCommand("harbour.close", () => active.close()),
    vscode.commands.registerCommand("harbour.findPort", () => findPort(active)),
    vscode.commands.registerCommand("harbour.stopProcess", () => stopProcess(active)),
    vscode.commands.registerCommand("harbour.tidyUp", () => tidyUp(active)),
    vscode.commands.registerCommand("harbour.watchPort", () => watchPort(active)),
    vscode.commands.registerCommand("harbour.endWatch", () => endWatches(active)),
    vscode.commands.registerCommand("harbour.suggestPorts", () => suggestPorts(active)),
    vscode.commands.registerCommand("harbour.startExpected", () => startExpected(active)),
    vscode.commands.registerCommand("harbour.showLog", () => active.show()),
    vscode.commands.registerCommand("harbour.exportLog", () => active.log.export()),
    // Only our key binding for Escape runs this.
    vscode.commands.registerCommand("harbour.leaveList", leaveList),
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration("harbour.docker")) active.applyDockerSetting();
      if (change.affectsConfiguration(SETTING)) active.expectations.read();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      active.expectations.read();
      void active.projects.lookUp();
    }),
    vscode.window.tabGroups.onDidChangeTabs(() => active.takeOver()),
    vscode.window.registerWebviewViewProvider(SIDEBAR_VIEW_ID, active.views, {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    statusBar.item
  );
}

/** VS Code waits for what this returns, for up to five seconds. */
export function deactivate() {
  const closing = harbour?.dispose();
  harbour = undefined;
  return closing;
}
