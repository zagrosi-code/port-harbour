import * as vscode from "vscode";
import { openPage } from "./actions";
import { ContainerLogs } from "./containerLogs";
import {
  CHANGING, CONTAINER_LABELS, containerActions, webPages,
  type ContainerAction, type ContainerChange, type DockerContainer, type DockerSnapshot
} from "./docker";
import { changeContainer, findContainer, listContainers } from "./dockerCli";
import { DockerScanner } from "./dockerScanner";
import type { Questions } from "./questions";
import type { Listing } from "./recognition";
import { uptime } from "./uptime";

/** Whoever looks for a port must not wait long for a container's name. */
const BRIEF_SECONDS = 5;
/** After this another container may be at a port, and only Docker would know. */
const RECENT_MS = 60_000;

/** This window's containers: what Docker last said about them, and what may be done with one. */
export class Quay {
  /** The containers that Docker listed last, to a view or to a command. */
  known: readonly DockerContainer[] = [];
  /** The same, unless Docker did not answer. */
  private listing: Listing | undefined;
  private watcher: DockerScanner | undefined;
  private latest: DockerSnapshot | undefined;
  /** What Docker is doing for us, by container ID. */
  private readonly busy = new Map<string, ContainerChange>();
  private readonly logs = new ContainerLogs();

  constructor(private readonly questions: Questions, private readonly broadcast: (message: unknown) => void) {}

  get enabled(): boolean {
    return vscode.workspace.getConfiguration("harbour").get<boolean>("docker", true) !== false;
  }

  /** What Docker listed last, if it was asked within the last minute. */
  get recent(): Listing | undefined {
    return this.listing && uptime() - this.listing.asked <= RECENT_MS ? this.listing : undefined;
  }

  /** The latest snapshot as the views get it. */
  get message() {
    if (!this.latest) return undefined;
    const containers = this.latest.containers.map((container) => ({ ...container, busy: this.busy.get(container.id) }));
    return { type: "docker_snapshot", data: { ...this.latest, containers } };
  }

  /** The containers as of now: those of the last poll or, while nobody watches, of one brief look. */
  async current(): Promise<readonly DockerContainer[]> {
    if (this.latest || !this.enabled) return this.known;
    const asked = uptime();
    // Without an answer the ports are still worth showing, only under the name of Docker's process.
    const found = await listContainers(AbortSignal.timeout(BRIEF_SECONDS * 1000)).catch(() => undefined);
    // A poll that answered meanwhile is newer, and a Docker turned off meanwhile stays out of sight.
    if (!this.latest && this.enabled) this.learn(asked, found);
    return this.known;
  }

  watch() {
    if (this.watcher || !this.enabled) return;
    const interval = vscode.workspace.getConfiguration("harbour").get<number>("dockerIntervalMs") ?? 3000;
    this.watcher = new DockerScanner((message) => {
      if (message.type === "event") {
        this.broadcast({ type: "docker_event", data: message.data });
        return;
      }
      this.latest = message.data;
      const { available, containers, scan_ms } = message.data;
      this.learn(uptime() - scan_ms, available ? { containers, engine: message.engine } : undefined);
      this.broadcast(this.message);
    }, interval);
    this.watcher.start();
  }

  unwatch() {
    this.watcher?.dispose();
    this.watcher = undefined;
    this.latest = undefined;
    this.known = [];
    this.listing = undefined;
  }

  /** Ends all that watches Docker or follows a log. What Docker is doing to a container is for Docker to finish. */
  dispose() {
    this.unwatch();
    this.logs.dispose();
  }

  /** Takes over what Docker has answered, if it has. */
  private learn(asked: number, found?: Omit<Listing, "asked">) {
    this.known = found?.containers ?? [];
    this.listing = found && { ...found, asked };
  }

  /** Does what a view asks. The message is untrusted: it points at a container of the latest snapshot, no more. */
  async act({ id, action, port }: Record<string, unknown>, answered: () => void) {
    const container = this.known.find((known) => known.id === id);
    const offered = container && containerActions(container).find((name) => name === action);
    if (!offered) return;
    if (offered !== "open") {
      await this.run(container, offered, answered);
      return;
    }
    const page = webPages(container).find((known) => known.port === port);
    if (page) await attempt(offered, container, () => openPage(page.url));
  }

  /** The container must come from Docker's own list, never from a message. */
  async run(container: DockerContainer, action: Exclude<ContainerAction, "open">, answered?: () => void) {
    await attempt(action, container, async () => {
      if (action === "logs") this.logs.follow(container);
      else await this.change(container, action, answered);
    });
  }

  private async change(container: DockerContainer, change: ContainerChange, answered?: () => void) {
    const { id, name } = container;
    if (this.tellIfBusy(container)) return;
    const asks = change !== "start";
    if (asks && !(await this.confirm(container, change, answered))) return;
    // While the question was open, Docker was turned off or another view had something else done to the container.
    if (!this.enabled || this.tellIfBusy(container)) return;
    this.busy.set(id, change);
    if (this.latest) this.broadcast(this.message);
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `${CHANGING[change]} ${name}` }, async () => {
        if (asks && !(await isUnchanged(container))) {
          vscode.window.showInformationMessage(`Container ${name} changed since the question opened, so nothing was done.`);
          return;
        }
        if (!this.enabled) return;
        await changeContainer(change, id);
        vscode.window.setStatusBarMessage(`${CHANGED[change]} ${name}`, 3000);
      });
    } finally {
      this.busy.delete(id);
      // Until Docker tells the new state, the views keep showing what they were told last.
      this.watcher?.refresh();
    }
  }

  /** Whether Docker is still at work on it. A view shows that, but the list of ports does not. */
  private tellIfBusy({ id, name }: DockerContainer) {
    const change = this.busy.get(id);
    if (change) vscode.window.showInformationMessage(`${CHANGING[change]} ${name} is still under way.`);
    return change !== undefined;
  }

  private confirm({ name, image, project }: DockerContainer, change: ContainerChange, answered?: () => void) {
    const word = CONTAINER_LABELS[change];
    let detail = `Image ${image}${project ? `, Compose project ${project}` : ""}.`;
    // Finding out whether it was would hold up the question. A restart keeps such a container.
    if (change === "stop") detail += " If it was started with --rm, Docker deletes it as soon as it stops.";
    return this.questions.ask(`${word} container ${name}?`, word, { detail, answered });
  }
}

const CHANGED: Record<ContainerChange, string> = { start: "Started", stop: "Stopped", restart: "Restarted" };

/** The last poll can be old and a question can stay open for long, so only what Docker says now counts. */
async function isUnchanged({ id, name, state }: DockerContainer) {
  const now = await findContainer(id);
  return now?.name === name && now.state === state;
}

async function attempt(action: ContainerAction, { name }: DockerContainer, task: () => Promise<void>) {
  try {
    await task();
  } catch (err) {
    vscode.window.showErrorMessage(`${CONTAINER_LABELS[action]} failed for ${name}: ${(err as Error).message}`);
  }
}
