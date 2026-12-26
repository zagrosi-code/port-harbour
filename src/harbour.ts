import * as vscode from "vscode";
import { Changes } from "./changes";
import { Expectations } from "./expectations";
import { keep } from "./kept";
import { Leftovers } from "./leftovers";
import type { Snapshot, SocketRow } from "./listeners";
import { Logbook } from "./logbook";
import { Lookout } from "./lookout";
import { scanning } from "./palette";
import { Projects } from "./projects";
import { Quay } from "./quay";
import { Questions } from "./questions";
import { Scanner } from "./scanner";
import { Starts } from "./starts";
import type { StatusBar } from "./statusBar";
import { ProcessStopper } from "./stop";
import { uptime } from "./uptime";
import { Views, type HarbourView } from "./views";

/** How long a scanner that ended by itself stays away while something is watched or started. */
const RETRY_MS = 30_000;

const CLOSED = "harbour.closed";

/** One window's harbour: up to two views and some watches over one scanner, one quay of containers and one mute switch. */
export class Harbour {
  readonly views: Views;
  readonly projects: Projects;
  readonly leftovers: Leftovers;
  readonly changes = new Changes();
  readonly log = new Logbook(this.changes, (message) => this.views.broadcast(message));
  readonly lookout: Lookout;
  readonly expectations: Expectations;
  readonly starts: Starts;
  readonly scanner: Scanner;
  readonly stopper: ProcessStopper;
  readonly quay: Quay;
  /** VS Code keeps this with the workspace, since it brings the Activity Bar view back by itself. */
  private closed: boolean;
  private disposed = false;
  private muted: boolean;
  private retry: NodeJS.Timeout | undefined;
  /** How many commands need to know who listens. */
  private lookers = 0;
  /** Whether the scanner was told to run for somebody without a view. */
  private wasAwaited = false;
  /** The views whose page has begun to listen, and what the first of them in sight is to show. */
  private ready = new WeakSet<HarbourView>();
  private target: { type: "show"; row?: SocketRow } | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly statusBar: StatusBar,
    onMessage: (harbour: Harbour, view: HarbourView, message: unknown) => void
  ) {
    this.closed = context.workspaceState?.get<boolean>(CLOSED) ?? false;
    this.muted = context.globalState?.get<boolean>("harbour.muted") ?? false;
    this.projects = new Projects(context.globalStorageUri, () => this.showExpected());
    this.leftovers = new Leftovers(this.projects);
    this.views = new Views(context.extensionUri, {
      onMessage: (view, message) => onMessage(this, view, message),
      onShown: () => this.tend(),
      onVisibility: (view) => {
        this.sendControls(view);
        this.sendTarget(view);
      },
      onGone: () => this.tend()
    });
    this.lookout = new Lookout(context, this);
    this.expectations = new Expectations(context, this);
    this.starts = new Starts(context, this);
    this.scanner = new Scanner(context, (snapshot) => {
      this.leftovers.judge(snapshot);
      this.lookout.judge(snapshot);
    }, (message) => {
      this.stopper.recheck();
      if (!message) return;
      if (message.type === "snapshot") this.compare(message.data);
      else this.retryLater();
      this.views.broadcast(message);
      this.showStatus();
    });
    const questions = new Questions();
    this.stopper = new ProcessStopper(this.scanner, this.leftovers, questions);
    this.quay = new Quay(questions, (message) => this.views.broadcast(message));
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get isSeen(): boolean {
    return !this.closed && this.views.mounted.length > 0;
  }

  /** Whether the user has a view before his eyes. One behind another tab only goes on. */
  get isInSight(): boolean {
    return !this.closed && this.views.mounted.some(({ visible }) => visible);
  }

  /** Whether anybody can tell who listens now. */
  get isLooking(): boolean {
    return this.scanner.running && this.changes.isCurrent(uptime());
  }

  showPanel() {
    this.reopen();
    this.views.showPanel();
    this.tend();
  }

  /** Brings a panel back to life that was open when VS Code restarted its extensions. A closed harbour stays closed. */
  takeOver(isStarting = false) {
    if (this.disposed) return;
    if (this.closed) this.views.closePanel();
    else this.views.takeOver(isStarting);
  }

  async openSidebar() {
    this.reopen();
    try {
      await this.views.showSidebar();
      this.tend();
    } catch (err) {
      console.error("[harbour] failed to open sidebar", err);
      this.showPanel();
    }
  }

  close() {
    this.setClosed(true);
    this.ready = new WeakSet();
    this.lookout.rest(true);
    this.starts.forget();
    this.views.closePanel();
    this.tend();
    // VS Code owns the sidebar. Leave a reopen button without hiding unrelated views.
    this.syncControls();
  }

  reopen() {
    if (!this.closed) return;
    this.setClosed(false);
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
    this.ready.add(view);
    if (!this.log.isEmpty) this.views.post(view, this.log.message);
    if (this.lookout.all.length) this.views.post(view, this.lookout.message);
    if (this.expectations.all.length) this.views.post(view, this.expectations.message);
    if (this.scanner.latest) this.views.post(view, this.scanner.latest);
    if (this.quay.message) this.views.post(view, this.quay.message);
    this.sendTarget(view);
  }

  /** Shows a listener or, without one, the log: in a view that is in sight, or else in the Activity Bar. */
  async show(row?: SocketRow) {
    this.target = { type: "show", row };
    const open = this.views.mounted.find((view) => view.visible && this.ready.has(view));
    if (open) this.views.focus(open);
    else await this.openSidebar();
    for (const view of this.views.mounted) this.sendTarget(view);
  }

  /** Runs what is needed now: the scanner for a view, a start or a watch, and what polls Docker for a view only. */
  tend() {
    const { isSeen, isAwaited } = this;
    this.wasAwaited = isAwaited;
    if (isSeen) this.lookout.rest(false);
    if (isSeen || isAwaited || (this.lookout.isActive && !this.disposed)) this.scanner.keep(isSeen || isAwaited);
    else this.scanner.stop();
    if (isSeen) this.quay.watch();
    else this.quay.unwatch();
    this.showStatus();
    void this.expectations.tellFaults();
  }

  /** Runs a task that needs to know who listens, from its first moment to its end and also while no view is open. */
  async looking(task: () => Promise<void>) {
    const isReadyNow = (this.isSeen || this.isAwaited) && this.isLooking;
    this.lookers++;
    try {
      const isReady = isReadyNow || await scanning(async () => {
        const next = this.scanner.next();
        this.tend();
        await next;
        return true;
      });
      if (isReady) await task();
    } finally {
      this.lookers--;
      this.tend();
    }
  }

  /** Shows what the tasks of the starts do, and looks at the ports as long as somebody waits for a server. */
  follow() {
    if (this.isAwaited) this.tend();
    else this.showExpected();
  }

  /** `harbour.docker` counts at once, in both directions. */
  applyDockerSetting() {
    if (!this.quay.enabled) this.quay.dispose();
    else if (this.isSeen) this.quay.watch();
    this.syncControls();
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.retry);
    this.views.dispose();
    this.tend();
    this.quay.dispose();
    return this.projects.dispose();
  }

  /** Finds out what is new in a frame, for the log, the chimes and the watches. */
  private compare(snapshot: Snapshot) {
    const news = this.changes.next(snapshot, this.quay.recent, uptime());
    if (!news) return;
    this.log.add(news.changes);
    if (news.chimes.length) this.views.broadcast({ type: "chimes", chimes: news.chimes });
    this.lookout.look(news);
    this.starts.look(news.look, this.scanner.since === snapshot.ts);
    // Docker is polled only for a view. Without one, this look finds the names for the next frame.
    if (news.asksDocker && !this.isSeen) void this.quay.current();
  }

  /** Whether somebody without a view waits for what the scanner finds. */
  private get isAwaited(): boolean {
    return !this.closed && !this.disposed && (this.lookers > 0 || this.starts.isWaiting);
  }

  /** A view offers to start the scanner again, but a watch or a start may have nobody who sees that. */
  private retryLater() {
    if (!this.lookout.isActive && !this.isAwaited) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.tend(), RETRY_MS);
    this.retry.unref();
  }

  private showStatus() {
    this.lookout.show();
    this.showExpected();
    this.statusBar.show(this.lookout, this.scanner.running);
  }

  private showExpected() {
    this.starts.answer();
    this.expectations.show();
    if (this.wasAwaited && !this.isAwaited) this.tend();
  }

  private sendTarget(view: HarbourView) {
    if (!this.target || !view.visible || !this.ready.has(view)) return;
    this.views.post(view, this.target);
    this.target = undefined;
  }

  private setClosed(value: boolean) {
    this.closed = value;
    keep(this.context, CLOSED, value);
  }

  private syncControls() {
    for (const view of this.views.mounted) this.sendControls(view);
  }
}
