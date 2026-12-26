import * as vscode from "vscode";
import type { News } from "./changes";
import { mayBeContainer } from "./docker";
import { Errand } from "./errand";
import type { Harbour } from "./harbour";
import { nameOf, serverOf, serversIn, type Sight } from "./identity";
import { keep } from "./kept";
import { isListener, type Snapshot, type SocketRow } from "./listeners";
import { serverLabel } from "./log";
import { scanning } from "./palette";
import { portsLabel } from "./text";
import { Bulletin } from "./views";
import { Watches, readWatches, reportText, stateLabel, type Report, type WatchedPort } from "./watches";

const KEPT = "harbour.watches";

/** The watches of this window. VS Code keeps them with its workspace, so they outlive a reload. */
export class Lookout {
  private readonly watches: Watches;
  /** While the harbour is closed, nothing runs for them. */
  private resting: boolean;
  private readonly bulletin: Bulletin;

  constructor(private readonly context: vscode.ExtensionContext, private readonly harbour: Harbour) {
    const kept = context.workspaceState?.get<{ watches?: unknown; resting?: unknown }>(KEPT);
    this.watches = new Watches(readWatches(kept?.watches));
    this.resting = kept?.resting === true;
    this.bulletin = new Bulletin(harbour, messageOf([]));
  }

  /** In the order of their ports, with who listens there if anybody can tell. */
  get all(): WatchedPort[] {
    const { isLooking } = this.harbour;
    return this.watches.all.map(({ watch: { port, name }, now, unclear }) => ({ port, name, ...(isLooking && !unclear && { now }) }));
  }

  get isResting() {
    return this.resting;
  }

  /** Whether the scanner has to run even without a view. */
  get isActive() {
    return !this.resting && this.all.length > 0;
  }

  get message() {
    return messageOf(this.all);
  }

  has(port: number) {
    return this.watches.has(port);
  }

  /** Marks the listeners at watched ports, so that wherever a watch can begin it can also end. */
  judge({ conns }: Snapshot) {
    for (const row of conns) {
      if (isListener(row) && this.has(row.port)) row.watched = true;
      else delete row.watched;
    }
  }

  /** Watches the port of a listener of the newest scan. */
  watch(row: SocketRow) {
    const { scanner: { known }, quay } = this.harbour;
    const server = known && serverOf(row, known.conns, quay.known);
    if (server) this.begin(server);
  }

  begin(server: Sight) {
    this.watches.begin(server);
    this.harbour.reopen();
    this.resting = false;
    this.changed();
    vscode.window.setStatusBarMessage(`Watching port ${server.row.port}`, 3000);
  }

  end(ports: readonly number[]) {
    for (const port of ports) this.watches.end(port);
    this.changed();
    vscode.window.setStatusBarMessage(`No longer watching ${portsLabel(ports)}`, 3000);
  }

  /** Closing the harbour gives the watches a rest, and opening it ends that. */
  rest(resting: boolean) {
    if (resting === this.resting || !this.all.length) return;
    this.resting = resting;
    this.keep();
  }

  /** Takes note of what is new, and tells what is worth a message. */
  look(news: News) {
    const reports = this.watches.look(this.harbour.changes, news);
    if (reports.length || news.renamed.length) this.keep();
    if (reports.length) void this.tell(reports);
  }

  /** Tells the views what has changed since the last time. */
  show() {
    this.bulletin.post(this.message);
  }

  private changed() {
    this.keep();
    this.harbour.scanner.review();
    this.harbour.tend();
  }

  private keep() {
    keep(this.context, KEPT, { watches: this.watches.all.map(({ watch }) => watch), resting: this.resting });
  }

  private async tell(reports: Report[]) {
    const [{ watch: { port }, now }, ...more] = reports;
    const show = more.length || now.is === "down" ? "Show Log" : "Show Listener";
    const end = more.length ? "End Watches…" : "End Watch";
    const answer = await vscode.window.showInformationMessage(reportText(reports), show, end);
    if (answer === "Show Log") await this.harbour.show();
    if (answer === "Show Listener") await this.harbour.show(this.watches.serverAt(port, this.harbour.changes)?.row);
    // A message can stay for long, and it ends no watch that began after it.
    const ports = reports.filter(({ watch }) => this.watches.isCurrent(watch)).map(({ watch }) => watch.port);
    if (answer === "End Watch" && ports.length) this.end(ports);
    if (answer === "End Watches…") await endWatches(this.harbour, ports);
  }
}

function messageOf(watches: readonly WatchedPort[]) {
  return { type: "watches", watches };
}

/** Lists what listens and is not watched yet. */
export async function watchPort(harbour: Harbour) {
  const servers = await scanning(async () => {
    const { conns } = await harbour.scanner.current();
    const containers = conns.some((row) => isListener(row) && mayBeContainer(row)) ? await harbour.quay.current() : [];
    return [...serversIn(conns, containers).values()].flat().filter(({ row }) => isListener(row));
  });
  if (!servers) return;
  const items = servers.filter(({ row }) => !harbour.lookout.has(row.port))
    .sort((a, b) => a.row.port - b.row.port)
    .map((server) => ({ label: String(server.row.port), description: serverLabel(nameOf(server)), server }));
  if (!items.length) {
    vscode.window.showInformationMessage(servers.length ? "Every listening port is watched already." : "No TCP port is listening.");
    return;
  }
  const picked = await vscode.window.showQuickPick(items, {
    title: "Watch a port", placeHolder: "VS Code tells you when its server stops, comes back or gives way to another",
    matchOnDescription: true
  });
  if (picked) harbour.lookout.begin(picked.server);
}

/** Lists the watches, with these already ticked. */
export async function endWatches({ lookout }: Harbour, ports: readonly number[] = []) {
  const { all } = lookout;
  if (!all.length) {
    vscode.window.showInformationMessage("No port is watched. Choose Watch Port… to begin.");
    return;
  }
  const picked = await new Errand().pickSeveral(all.map(({ port, name, now }) => ({
    label: String(port), description: [serverLabel(name), now && stateLabel(now, name)].filter(Boolean).join(" · "),
    port, picked: all.length === 1 || ports.includes(port)
  })), { title: "End watches", placeHolder: "Choose the ports that you need no messages about", matchOnDescription: true });
  if (picked.length) lookout.end(picked.map(({ port }) => port));
}
