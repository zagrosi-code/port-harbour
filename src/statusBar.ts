import * as vscode from "vscode";
import type { Lookout } from "./lookout";
import { counted } from "./text";
import { shortName, stateLabel } from "./watches";

/** The way into the harbour. It also shows the watches, because they keep the scanner running while no view is open. */
export class StatusBar {
  readonly item: vscode.StatusBarItem;

  constructor(command: string) {
    this.item = vscode.window.createStatusBarItem("port-harbour.open", vscode.StatusBarAlignment.Left, 90);
    this.item.name = "Port Harbour";
    this.item.command = command;
    this.draw("");
    this.item.show();
  }

  show({ all, isResting }: Lookout, isScanning: boolean) {
    if (!all.length) {
      this.draw("");
      return;
    }
    const [icon, state] = isResting
      ? ["eye-closed", "Paused until you open Port Harbour"]
      : isScanning ? ["eye", "Watching"] : ["warning", "The scanner does not run, so nothing is watched right now"];
    const ports = all.map(({ port, name, now }) => [port, shortName(name), now && stateLabel(now, name)].filter(Boolean).join(" · "));
    this.draw(` $(${icon}) ${all.length}`, `${state}:\n${ports.join("\n")}`, `${state}, ${counted(all.length, "port")}`);
  }

  private draw(suffix: string, tooltip = "", label = "") {
    const text = `$(plug) Port Harbour${suffix}`;
    const lines = ["Open Port Harbour", tooltip].filter(Boolean).join("\n\n");
    if (text === this.item.text && lines === this.item.tooltip) return;
    this.item.text = text;
    this.item.tooltip = lines;
    this.item.accessibilityInformation = label ? { label: `Port Harbour. ${label}` } : undefined;
  }
}
