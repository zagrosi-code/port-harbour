import type * as vscode from "vscode";
import { fields } from "./fields";
import type { Expectation } from "./expectedSetting";
import { keep } from "./kept";
import { readKey, type StarterKey } from "./starterKey";

const KEPT = "harbour.starters";
/** Ports that nobody expects any more keep their pick, since they may come back. */
const MOST = 200;

/** What the user has picked to start the server of a port, for the folder that expects it. */
interface Pick {
  port: number;
  folder?: string;
  starter: StarterKey;
}

/** The picks of this window. VS Code keeps them with its workspace, so they belong to one person on one computer. */
export class Picks {
  private readonly all: Pick[];

  constructor(private readonly context: vscode.ExtensionContext) {
    this.all = readPicks(context.workspaceState?.get<unknown>(KEPT));
  }

  of(place: Expectation): StarterKey | undefined {
    return this.all.find(isFor(place))?.starter;
  }

  remember(place: Expectation, starter: StarterKey) {
    const at = this.all.findIndex(isFor(place));
    if (at >= 0) this.all.splice(at, 1);
    this.all.unshift({ port: place.port, ...(place.folder && { folder: place.folder.uri.toString() }), starter });
    this.all.splice(MOST);
    keep(this.context, KEPT, this.all);
  }
}

function isFor({ port, folder }: Expectation) {
  return (pick: Pick) => pick.port === port && pick.folder === folder?.uri.toString();
}

/** Anybody may have written what was kept. Whatever makes no sense is left out. */
function readPicks(kept: unknown): Pick[] {
  return (Array.isArray(kept) ? kept : []).slice(0, MOST).flatMap((entry: unknown) => {
    const { port, folder, starter } = fields(entry);
    const key = readKey(starter);
    if (typeof port !== "number" || !key || (folder !== undefined && typeof folder !== "string")) return [];
    return { port, ...(folder !== undefined && { folder }), starter: key };
  });
}
