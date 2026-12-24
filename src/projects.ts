import { readdir, readFile, realpath, stat } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";

/** Where a folder really is, whatever links or letters led to it, and what Git has there. */
interface Place {
  path: string;
  /** The top folder of its clone or worktree. */
  tree?: string;
  /** The repository that a clone shares with all its worktrees. */
  repository?: string;
}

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
}

const MINUTE = 60_000;

/** Tells which projects are open in this window, and which ones surely nobody works on. */
export class Projects {
  /** Every project that was seen in this run, and whether one of its servers may have had a client. */
  private readonly seen = new Map<string, boolean>();
  private survey: Survey | undefined;
  private looking: Promise<void> | undefined;

  /** `onLook` runs whenever something new may be known. */
  constructor(private readonly onLook: () => void) {}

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

  /** Whether a project is neither open in this window nor in use. What is not known speaks against it. */
  isForgotten(root: string): boolean {
    const survey = this.current();
    const { seen, open } = this;
    const project = survey && workIn(survey, root);
    if (!survey || !open || !project || open.some((folder) => belongTogether(folder, project))) return false;
    return [...seen].every(([each, isUsed]) => {
      const other = workIn(survey, each);
      return !isUsed || (survey.projects.has(each) && !(other && areServedTogether(other, project)));
    });
  }

  /** What is known about the folders that are open now. What is old or missing is looked up beside, for the next time. */
  private current(): Survey | undefined {
    const survey = this.survey?.folders === openFolders() ? this.survey : undefined;
    const isFresh = survey && performance.now() - survey.at < MINUTE
      && [...this.seen.keys()].every((each) => survey.projects.has(each));
    if (!isFresh) void this.lookUp();
    return survey;
  }

  /** Looks everything up anew, or waits for a look that is under way. */
  lookUp(): Promise<void> {
    return this.looking ??= this.look().finally(() => { this.looking = undefined; });
  }

  /** Until the next look nothing is known. */
  forget() {
    this.survey = undefined;
  }

  /** One at a time and one after the other, so that a drive that does not answer blocks one thread of VS Code's, not all. */
  private async look() {
    const at = performance.now();
    const folders = openFolders();
    const open = new Map<string, Place[] | undefined>();
    for (const { uri } of vscode.workspace.workspaceFolders ?? []) open.set(uri.toString(), await attempt(() => placesOf(uri)));
    const home = await attempt(async () => realpath(os.homedir()).catch(() => os.homedir()));
    const projects = new Map<string, Project | undefined>();
    for (const root of [...this.seen.keys()]) {
      const place = await attempt(() => placeOf(root));
      projects.set(root, place && { ...place, isInstalled: home === undefined || isInstalled(place, home) });
    }
    this.survey = { at, folders, open, projects };
    this.onLook();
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

/** What cannot be looked up is not known. */
async function attempt<T>(look: () => Promise<T>): Promise<T | undefined> {
  try {
    return await look();
  } catch {
    return undefined;
  }
}

/** For what may be missing. Any other error means that nobody can tell. */
function unlessMissing(err: NodeJS.ErrnoException): undefined {
  if (err.code !== "ENOENT" && err.code !== "ENOTDIR") throw err;
}

async function placesOf({ scheme, fsPath }: vscode.Uri) {
  if (scheme !== "file") return undefined;
  // A folder that is gone holds no server.
  if (!(await stat(fsPath).catch(unlessMissing))) return [];
  const places = [await placeOf(fsPath)];
  // Some gather their projects in one folder by links. A link that leads nowhere opens none.
  for (const entry of await readdir(fsPath, { withFileTypes: true })) {
    const linked = entry.isSymbolicLink() && await attempt(() => placeOf(path.join(fsPath, entry.name)));
    if (linked) places.push(linked);
  }
  return places;
}

async function placeOf(folder: string): Promise<Place> {
  // Unlike its namesake in node:fs, this one asks the system, which also knows how the letters are written.
  const real = await realpath(folder);
  return { path: real, ...(await treeAround(real)) };
}

/** Finds the clone or worktree that a folder lies in. */
async function treeAround(tree: string): Promise<Omit<Place, "path">> {
  const git = path.join(tree, ".git");
  const found = await stat(git).catch(unlessMissing);
  if (found?.isDirectory()) return { tree, repository: await realpath(git) };
  if (found) {
    // A worktree has a file here that names its own part of the repository, and that part names the whole.
    const own = await readPath(git, "gitdir: ");
    return { tree, repository: await realpath(await readPath(path.join(own, "commondir")).catch(unlessMissing) ?? own) };
  }
  const parent = path.dirname(tree);
  return parent === tree ? {} : treeAround(parent);
}

/**
 * The path that a small file of Git's holds after its label. A project can come from anywhere, so nothing but a file is
 * opened, and on Windows, which would sign in there, no path is followed to another drive or computer.
 */
async function readPath(file: string, label = "") {
  const found = await stat(file);
  const line = found.isFile() && found.size <= 4096 ? (await readFile(file, "utf8")).trim() : "";
  const target = path.resolve(path.dirname(file), line.slice(label.length));
  if (line.length <= label.length || !line.startsWith(label) || path.parse(target).root !== path.parse(file).root) {
    throw new Error(`${file} names no folder`);
  }
  return target;
}

/** Whether one lies in the other, or both are trees of one repository. */
function belongTogether(one: Place, other: Place) {
  return areNested(one, other) || (one.repository !== undefined && one.repository === other.repository);
}

/** Whether a client of one speaks for the other. A clone is one project with many parts, and each worktree is other work. */
function areServedTogether(one: Place, other: Place) {
  return one.tree || other.tree ? one.tree === other.tree : areNested(one, other);
}

function areNested(one: Place, other: Place) {
  return holds(one.path, other.path) || holds(other.path, one.path);
}

function holds(outer: string, inner: string) {
  const way = path.relative(outer, inner);
  return way.split(path.sep)[0] !== ".." && !path.isAbsolute(way);
}

const PROGRAMS = /^(\/(usr|opt|nix|snap|var\/lib|System|Library|Applications)|[A-Z]:\\(Program Files.*|ProgramData|Windows))([\\/]|$)/i;
const PROGRAMS_AT_HOME = /^(\..*|Library|Applications|AppData|snap)([\\/]|$)/;

/**
 * Whether a program keeps its own servers there, such as an editor those of its extensions. They run for days without a
 * client, and nobody has forgotten them. The repository counts, because agents keep worktrees in a hidden folder.
 */
function isInstalled({ path: folder, repository = folder }: Place, home: string) {
  return PROGRAMS.test(repository) || (holds(home, repository) && PROGRAMS_AT_HOME.test(path.relative(home, repository)));
}
