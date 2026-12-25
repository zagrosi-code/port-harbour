import * as vscode from "vscode";
import { mayBeContainer } from "./docker";
import type { ExpectedPort, ExpectedState } from "./expected";
import { SETTING, folderName, openSetting, readExpectations } from "./expectedSetting";
import type { Fields } from "./fields";
import { isFree, nextFree } from "./freePort";
import type { Harbour } from "./harbour";
import { nameOf, type Sight } from "./identity";
import { keep } from "./kept";
import { rowRef } from "./listeners";
import { isDoubtful } from "./recognition";
import type { Place } from "./starts";
import { uptime } from "./uptime";
import { Bulletin } from "./views";

const TOLD = "harbour.expectedFaults";
/** It serves AirPlay, by itself on every Mac, and takes 5000 and 7000, where many projects want to be. */
const AIRPLAY = "ControlCenter";

/** The ports that the projects of this window expect, and who is there. A port that is missing is no reason for a message. */
export class Expectations {
  private setting = readExpectations();
  /** What the user has been told of all that makes no sense in the setting. */
  private told: readonly string[];
  /** What was found beside each port that is taken: the next one that nobody has, if there is any. */
  private readonly offers = new Map<number, number | undefined>();
  private isSearching = false;
  private readonly bulletin: Bulletin;

  constructor(private readonly context: vscode.ExtensionContext, private readonly harbour: Harbour) {
    const told = context.workspaceState?.get<unknown>(TOLD);
    this.told = Array.isArray(told) ? told : [];
    this.bulletin = new Bulletin(harbour, messageOf([]));
  }

  /** In the order of their ports, with who is there if anybody can tell. */
  get places(): Place[] {
    const { isLooking } = this.harbour;
    return this.setting.ports.map((expected) => ({ ...expected, now: isLooking ? this.stateOf(expected.port, expected.folder) : undefined }));
  }

  /** The same for a page, which knows a folder by its name. */
  get all(): ExpectedPort[] {
    return this.places.map((place) => {
      const { port, label, folder, now } = place;
      const name = folder && folderName(folder);
      const free = now?.is === "taken" ? this.offers.get(port) : undefined;
      return {
        port, label, ...(name && { folder: name }), ...(now && { now }), ...(free !== undefined && { free }),
        ...this.harbour.starts.describe(place)
      };
    });
  }

  get message() {
    return messageOf(this.all);
  }

  /** The port that a page points at. Its message is untrusted. */
  find({ port, folder }: Fields): Place | undefined {
    return this.places.find((place) => place.port === port && ((place.folder && folderName(place.folder)) || undefined) === folder);
  }

  /** Whether a port is expected already, by this folder or by the whole window. */
  has(port: number, { uri }: vscode.WorkspaceFolder) {
    return this.setting.ports.some((known) => known.port === port && (!known.folder || known.folder.uri.toString() === uri.toString()));
  }

  /** Takes over what the settings say now. */
  read() {
    this.setting = readExpectations();
    // Whatever has been put right is worth a message when it comes back.
    const told = this.told.filter((fault) => this.setting.faults.includes(fault));
    if (told.length < this.told.length) this.keepTold(told);
    void this.tellFaults();
    this.show();
  }

  /** Names once what is left out. Whoever only opens a repository is left in peace until a view is open. */
  async tellFaults() {
    const { faults } = this.setting;
    const [first, second, third, ...more] = faults.filter((fault) => !this.told.includes(fault));
    if (!first || !this.harbour.isSeen) return;
    this.keepTold(faults);
    const named = [first, second, third].filter(Boolean).join(", ");
    const answer = await vscode.window.showWarningMessage(`Left out of ${SETTING}: ${named}${more.length ? " and more" : ""}.`, "Open Setting");
    if (answer) await openSetting();
  }

  /** Tells the views what has changed, and looks for a free port beside every one that is taken. */
  show() {
    const taken = new Set(this.all.filter(({ now }) => now?.is === "taken").map(({ port }) => port));
    for (const [port, free] of this.offers) {
      if (!taken.has(port) || (free !== undefined && this.isUsed(free))) this.offers.delete(port);
    }
    this.bulletin.post(this.message);
    const next = [...taken].find((port) => !this.offers.has(port));
    if (next !== undefined && this.harbour.isSeen && !this.isSearching) void this.search(next);
  }

  /** Copies the free port beside a taken one. It was found a while ago, so it is tried once more. */
  async copyFree(port: unknown) {
    const found = typeof port === "number" ? this.offers.get(port) : undefined;
    if (typeof port !== "number" || found === undefined) return;
    const free = await isFree(found) ? found : await this.nextFree(found);
    if (free !== found) {
      this.offers.set(port, free);
      this.show();
    }
    if (free === undefined) {
      vscode.window.showInformationMessage(`Somebody has come to ${found}, and no other free port was found.`);
      return;
    }
    try {
      await vscode.env.clipboard.writeText(String(free));
      vscode.window.setStatusBarMessage(`Copied ${free}${free === found ? "" : `, because somebody has come to ${found}`}`, 3000);
    } catch (err) {
      vscode.window.showErrorMessage(`Copy failed: ${(err as Error).message}`);
    }
  }

  /** One search at a time, because two trials of one port would be in each other's way. */
  private async search(port: number) {
    this.isSearching = true;
    const free = await this.nextFree(port);
    this.isSearching = false;
    this.offers.set(port, free);
    this.show();
  }

  private nextFree(port: number) {
    return nextFree(port, (next) => this.isUsed(next) || [...this.offers.values()].includes(next));
  }

  /** Whether somebody listens at a port, or a project wants to. */
  private isUsed(port: number) {
    return this.setting.ports.some((known) => known.port === port) || this.serversAt(port).length > 0;
  }

  /** What the first look after a long time has missed went at some time before it. */
  private serversAt(port: number) {
    return this.harbour.changes.serversAt(port).filter(({ gone }) => gone?.from === undefined);
  }

  /** The project's own server counts first, and only if all are somebody else's the port is taken. */
  private stateOf(port: number, folder?: vscode.WorkspaceFolder): ExpectedState {
    const servers = this.serversAt(port).map((server) => {
      const isKnown = !isDoubtful(server, uptime());
      return { row: server.row, by: isKnown ? nameOf(server) : {}, isOwn: isKnown ? this.isOwn(server, folder) : undefined };
    });
    const first = servers.find(({ isOwn }) => isOwn) ?? servers.find(({ isOwn }) => isOwn === undefined) ?? servers[0];
    if (!first) return { is: "missing" };
    const { row, by, isOwn } = first;
    return { is: isOwn ? "up" : isOwn === undefined ? "unclear" : "taken", by, row: rowRef(row) };
  }

  /** Whether a server belongs to the folder or, without one, to any of the window. Nothing if nobody can tell. */
  private isOwn({ row, container }: Sight, folder?: vscode.WorkspaceFolder): boolean | undefined {
    if (row.process === AIRPLAY && !row.project_root) return false;
    const root = mayBeContainer(row) ? container?.folder : row.project_root;
    const folders = folder ? [folder] : vscode.workspace.workspaceFolders ?? [];
    const isOwn = root ? this.harbour.projects.isOpenIn(folders, root) : undefined;
    // A forward may lead to just what the project needs, whoever has opened it.
    return row.forward && !isOwn ? undefined : isOwn;
  }

  private keepTold(faults: readonly string[]) {
    this.told = faults;
    keep(this.context, TOLD, faults);
  }
}

function messageOf(ports: readonly ExpectedPort[]) {
  return { type: "expected", ports };
}
