import { realpath } from "node:fs/promises";
import * as os from "node:os";
import * as vscode from "vscode";
import { OtherWindows } from "./otherWindows";
import { areServedTogether, attempt, belongTogether, isInstalled, placeOf, placesOf, type Place } from "./places";

interface Project extends Place {
  /** Whether a program keeps its own servers there, and nobody works on it. */
  isInstalled: boolean;
}

/** What was found out at one time. */
interface Survey {
  at: number;
  /** Which folders were open. */
  folders: string;
  /** Where each of them is, by its address. One that cannot be looked up has no places. */
  open: Map<string, Place[] | undefined>;
  /** A project that cannot be looked up has no place. */
  projects: Map<string, Project | undefined>;
  /** Where the folders of other windows are. */
  elsewhere: Place[];
}

const MINUTE = 60_000;

/** Tells which projects are open in this window, and which ones surely nobody works on. */
export class Projects {
  /** Every project that was seen in this run, and whether one of its servers may have had a client. */
  private readonly seen = new Map<string, boolean>();
  /** Where each folder was that this window has had open, when it answered last. */
  private readonly found = new Map<string, Place[]>();
  private survey: Survey | undefined;
  private looking: Promise<void> | undefined;
  private readonly otherWindows: OtherWindows | undefined;

  /** All windows of the user have the same `storage`. `onLook` runs whenever something new may be known. */
  constructor(storage: vscode.Uri | undefined, private readonly onLook: () => void) {
    // On a desktop its address has a scheme of its own, and only that of a file leads to a network drive.
    if (storage) this.otherWindows = new OtherWindows(storage.with({ scheme: "file" }).fsPath, () => void this.lookUp());
  }

  /** Where the folders of this window are, as long as that can be told of each. */
  get open(): Place[] | undefined {
    const places = this.survey?.folders === openFolders() ? [...this.survey.open.values()] : [];
    const known = places.flatMap((each) => each ?? []);
    return known.length && !places.includes(undefined) ? known : undefined;
  }

  /** Remembers a project, and for the rest of this run also that somebody uses it. */
  note(root: string, isUsed: boolean) {
    this.seen.set(root, isUsed || this.seen.get(root) === true);
  }

  /** Whether a project is open in one of these folders. Nothing if nobody can tell, or not yet. */
  isOpenIn(folders: readonly vscode.WorkspaceFolder[], root: string): boolean | undefined {
    this.note(root, false);
    const survey = this.current();
    const project = survey?.projects.get(root);
    if (!survey || !project) return undefined;
    const places = folders.map(({ uri }) => survey.open.get(uri.toString()));
    if (places.some((known) => known?.some((place) => belongTogether(place, project)))) return true;
    return places.every((known) => known?.length) ? false : undefined;
  }

  /** Whether a project is neither open nor in use, as far as the windows know. What this one cannot tell speaks against it. */
  isForgotten(root: string): boolean {
    const survey = this.current();
    const { seen, open } = this;
    const project = survey && workIn(survey, root);
    if (!survey || !open || !project || [...open, ...survey.elsewhere].some((folder) => belongTogether(folder, project))) return false;
    return [...seen].every(([each, isUsed]) => {
      const other = workIn(survey, each);
      return !isUsed || (survey.projects.has(each) && !(other && areServedTogether(other, project)));
    });
  }

  /** What is known about the folders that are open now. What is old or missing is looked up beside, for the next time. */
  private current(): Survey | undefined {
    const { survey } = this;
    if (!survey || !this.isWhole(survey) || performance.now() - survey.at >= MINUTE) void this.lookUp();
    return survey?.folders === openFolders() ? survey : undefined;
  }

  /** Whether a survey has all that is open and all that was seen. */
  private isWhole({ folders, projects }: Survey) {
    return folders === openFolders() && [...this.seen.keys()].every((each) => projects.has(each));
  }

  /** Looks everything up anew, or waits for a look that is under way. The other windows learn at once what is open here. */
  lookUp(): Promise<void> {
    this.tell();
    return this.looking ??= this.look().finally(() => { this.looking = undefined; });
  }

  /** Until the next look nothing is known. */
  forget() {
    this.survey = undefined;
  }

  dispose() {
    return this.otherWindows?.dispose();
  }

  /** Until a folder has answered, its own path has to do. */
  private tell() {
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(({ uri }) => uri.scheme === "file");
    this.otherWindows?.tell(folders.map(({ uri }) => this.found.get(uri.toString()) ?? [{ path: uri.fsPath }]));
  }

  /** One at a time and one after the other, so that a drive that does not answer blocks one thread of VS Code's, not all. */
  private async look() {
    const at = performance.now();
    const folders = openFolders();
    const open = new Map<string, Place[] | undefined>();
    for (const { uri } of vscode.workspace.workspaceFolders ?? []) {
      const places = await attempt(() => placesOf(uri));
      open.set(uri.toString(), places);
      if (places?.length) this.found.set(uri.toString(), places);
      this.tell();
    }
    const home = await attempt(async () => realpath(os.homedir()).catch(() => os.homedir()));
    const projects = new Map<string, Project | undefined>();
    for (const root of [...this.seen.keys()]) {
      const place = await attempt(() => placeOf(root));
      projects.set(root, place && { ...place, isInstalled: home === undefined || isInstalled(place, home) });
    }
    // The others come last, because Tidy Up looks right before it stops anything.
    const elsewhere = await this.otherWindows?.ask() ?? [];
    const survey = { at, folders, open, projects, elsewhere };
    this.survey = survey;
    this.onLook();
    // Whoever came while it looked waits for this look, and may have opened a folder or seen a project since it began.
    if (!this.isWhole(survey)) await this.look();
  }
}

/** Where somebody may work. Nobody does on a project that belongs to a program. */
function workIn({ projects }: Survey, root: string): Place | undefined {
  const project = projects.get(root);
  return project?.isInstalled ? undefined : project;
}

/** Tells one set of open folders from another. */
function openFolders() {
  return (vscode.workspace.workspaceFolders ?? []).map(({ uri }) => uri.toString()).join("\n");
}
