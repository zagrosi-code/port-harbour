import * as vscode from "vscode";
import { Leftovers } from "./leftovers";
import { Quay } from "./quay";
import { Questions } from "./questions";
import { Scanner } from "./scanner";
import { ProcessStopper } from "./stop";
import { Views, type HarbourView } from "./views";

/** One window's harbour: up to two views over one scanner, one quay of containers and one mute switch. */
export class Harbour {
  readonly views: Views;
  readonly leftovers = new Leftovers();
  readonly scanner: Scanner;
  readonly stopper: ProcessStopper;
  readonly quay: Quay;
  private closed = false;
  private muted: boolean;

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
    this.scanner = new Scanner(context, this.leftovers, (message) => {
      this.stopper.recheck();
      if (message) this.views.broadcast(message);
    });
    const questions = new Questions();
    this.stopper = new ProcessStopper(this.scanner, this.leftovers, questions);
    this.quay = new Quay(questions, (message) => this.views.broadcast(message));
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
      type: "controls", muted: this.muted, visible: view.visible, closed: this.closed, docker: this.quay.enabled,
      remote: vscode.env.remoteName
    });
  }

  /** Catches up a view that mounted after the last scan. */
  replay(view: HarbourView) {
    if (this.scanner.latest) this.views.post(view, this.scanner.latest);
    if (this.quay.message) this.views.post(view, this.quay.message);
  }

  ensureScanners() {
    if (!this.inUse) return;
    if (!this.scanner.running) this.scanner.start();
    this.quay.watch();
  }

  /** `harbour.docker` counts at once, in both directions. */
  applyDockerSetting() {
    if (!this.quay.enabled) this.quay.dispose();
    else if (this.inUse) this.quay.watch();
    this.syncControls();
  }

  dispose() {
    this.views.dispose();
    this.stopScannersIfIdle();
    this.quay.dispose();
  }

  private get inUse() {
    return !this.closed && this.views.mounted.length > 0;
  }

  private syncControls() {
    for (const view of this.views.mounted) this.sendControls(view);
  }

  private stopScannersIfIdle() {
    if (this.inUse) return;
    this.scanner.stop();
    this.quay.unwatch();
  }
}
