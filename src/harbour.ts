import * as vscode from "vscode";
import type { DockerSnapshot } from "./docker";
import { DockerScanner } from "./dockerScanner";
import { Scanner } from "./scanner";
import { ProcessStopper } from "./stop";
import { Views, type HarbourView } from "./views";

/** One window's harbour: up to two views over one scanner, one Docker watcher and one mute switch. */
export class Harbour {
  readonly views: Views;
  readonly scanner: Scanner;
  readonly stopper: ProcessStopper;
  private closed = false;
  private muted: boolean;
  private docker: DockerScanner | undefined;
  private latestDocker: { type: "docker_snapshot"; data: DockerSnapshot } | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    onMessage: (harbour: Harbour, view: HarbourView, message: unknown) => void
  ) {
    this.muted = context.globalState?.get<boolean>("harbour.muted") ?? false;
    this.views = new Views(context.extensionUri, {
      onMessage: (view, message) => onMessage(this, view, message),
      onShown: () => this.ensureScanners(),
      onVisibility: (view) => this.sendControls(view),
      onGone: () => this.stopScannersIfIdle()
    });
    this.scanner = new Scanner(context, (message) => {
      this.stopper.recheck();
      if (message) this.views.broadcast(message);
    });
    this.stopper = new ProcessStopper(this.scanner);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  showPanel() {
    this.reopen();
    this.views.showPanel();
    this.ensureScanners();
  }

  async openSidebar() {
    this.reopen();
    try {
      await this.views.showSidebar();
      this.ensureScanners();
    } catch (err) {
      console.error("[harbour] failed to open sidebar", err);
      this.showPanel();
    }
  }

  close() {
    this.closed = true;
    this.views.closePanel();
    this.stopScannersIfIdle();
    // VS Code owns the sidebar. Leave a reopen button without hiding unrelated views.
    this.syncControls();
  }

  reopen() {
    if (!this.closed) return;
    this.closed = false;
    this.syncControls();
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  setMuted(value: boolean) {
    this.muted = value;
    this.syncControls();
    return this.context.globalState.update("harbour.muted", value);
  }

  sendControls(view: HarbourView) {
    this.views.post(view, {
      type: "controls", muted: this.muted, visible: view.visible, closed: this.closed, remote: vscode.env.remoteName
    });
  }

  /** Catches up a view that mounted after the last scan. */
  replay(view: HarbourView) {
    if (this.scanner.latest) this.views.post(view, this.scanner.latest);
    if (this.latestDocker) this.views.post(view, this.latestDocker);
  }

  ensureScanners() {
    if (this.closed || !this.views.mounted.length) return;
    if (!this.scanner.running) this.scanner.start();
    if (!this.docker) this.startDocker();
  }

  dispose() {
    this.views.dispose();
    this.stopScannersIfIdle();
  }

  private syncControls() {
    for (const view of this.views.mounted) this.sendControls(view);
  }

  private stopScannersIfIdle() {
    if (!this.closed && this.views.mounted.length) return;
    this.scanner.stop();
    this.docker?.dispose();
    this.docker = undefined;
    this.latestDocker = undefined;
  }

  private startDocker() {
    const cfg = vscode.workspace.getConfiguration("harbour");
    if (cfg.get<boolean>("docker", true) === false) return;
    this.docker = new DockerScanner((message) => {
      if (message.type === "snapshot") {
        this.latestDocker = { type: "docker_snapshot", data: message.data };
        this.views.broadcast(this.latestDocker);
      } else {
        this.views.broadcast({ type: "docker_event", data: message.data });
      }
    }, cfg.get<number>("dockerIntervalMs") ?? 3000);
    this.docker.start();
  }
}
