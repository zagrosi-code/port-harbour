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

/** What was found out at one time. */
interface Survey {
  at: number;
  /** Which folders were open, and where they are. It has no places if that cannot be told of each. */
  folders: string;
  open?: Place[];
  /** A project that cannot be looked up, or that belongs to a program, has no place. */
  projects: Map<string, Place | undefined>;
}

const MINUTE = 60_000;

/** Tells the projects that surely nobody works on from the others. */
export class Projects {
  /** Every project that was seen in this run, and whether one of its servers may have had a client. */
  private readonly seen = new Map<string, boolean>();
  private survey: Survey | undefined;
  private looking: Promise<void> | undefined;

  /** Where the folders of this window are, as long as that can be told. */
  get open(): Place[] | undefined {
    return this.survey?.folders === openFolders() ? this.survey.open : undefined;
  }

  /** Remembers a project, and for the rest of this run also that somebody uses it. */
  note(root: string, isUsed: boolean) {
    this.seen.set(root, isUsed || this.seen.get(root) === true);
  }

  /**
   * Whether a project is neither open in this window nor in use. What is not known is looked up beside, for the next
   * time, and until then speaks against it.
   */
  isForgotten(root: string): boolean {
    const { seen, survey, open } = this;
    const isFresh = survey?.folders === openFolders() && performance.now() - survey.at < MINUTE
      && [...seen.keys()].every((each) => survey.projects.has(each));
    if (!isFresh) void this.lookUp();
    const project = survey?.projects.get(root);
    if (!survey || !open || !project || open.some((folder) => belongTogether(folder, project))) return false;
    return [...seen].every(([each, isUsed]) => {
      const other = survey.projects.get(each);
      return !isUsed || (survey.projects.has(each) && !(other && areServedTogether(other, project)));
    });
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
    const open = await attempt(() => placesOf(vscode.workspace.workspaceFolders ?? []));
    const home = await attempt(async () => realpath(os.homedir()).catch(() => os.homedir()));
    const projects = new Map<string, Place | undefined>();
    for (const root of [...this.seen.keys()]) {
      const place = await attempt(() => placeOf(root));
      projects.set(root, place && home !== undefined && !isInstalled(place, home) ? place : undefined);
    }
    this.survey = { at, folders, open, projects };
  }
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

async function placesOf(folders: readonly vscode.WorkspaceFolder[]) {
  const places: Place[] = [];
  for (const { uri } of folders) {
    if (uri.scheme !== "file") return undefined;
    // A folder that is gone holds no server.
    if (!(await stat(uri.fsPath).catch(unlessMissing))) continue;
    places.push(await placeOf(uri.fsPath));
    // Some gather their projects in one folder by links. A link that leads nowhere opens none.
    for (const entry of await readdir(uri.fsPath, { withFileTypes: true })) {
      const linked = entry.isSymbolicLink() && await attempt(() => placeOf(path.join(uri.fsPath, entry.name)));
      if (linked) places.push(linked);
    }
  }
  return places.length ? places : undefined;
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
