import { readdir, readFile, realpath, stat } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";

/** Where a folder really is, whatever links or letters led to it, and the repository that all its worktrees share. */
interface Place {
  path: string;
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

/** Tells the projects that this window works on from others. */
export class OpenProjects {
  /** Every project that was asked about in this run. */
  private readonly roots = new Set<string>();
  private survey: Survey | undefined;
  private looking: Promise<void> | undefined;

  /** Where the folders of this window are, as long as that can be told. */
  get open(): Place[] | undefined {
    return this.survey?.folders === openFolders() ? this.survey.open : undefined;
  }

  /** Whether it is surely no project of this window. What is not known is looked up beside, for the next time. */
  isElsewhere(root: string): boolean {
    this.roots.add(root);
    const { survey, open } = this;
    const isFresh = survey?.folders === openFolders() && survey.projects.has(root) && performance.now() - survey.at < MINUTE;
    if (!isFresh) void this.lookUp();
    const project = survey?.projects.get(root);
    return Boolean(open && project && !open.some((folder) => belongTogether(folder, project)));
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
    for (const root of [...this.roots]) {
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
  return { path: real, repository: await repositoryAround(real) };
}

/** Git keeps one repository for a clone and all its worktrees. */
async function repositoryAround(folder: string): Promise<string | undefined> {
  const git = path.join(folder, ".git");
  const found = await stat(git).catch(unlessMissing);
  if (found?.isDirectory()) return realpath(git);
  if (found) {
    // A worktree has a file here that names its own part of the repository, and that part names the whole.
    const own = await readPath(git, "gitdir: ");
    return realpath(await readPath(path.join(own, "commondir")).catch(unlessMissing) ?? own);
  }
  const parent = path.dirname(folder);
  return parent === folder ? undefined : repositoryAround(parent);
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
  return holds(one.path, other.path) || holds(other.path, one.path)
    || (one.repository !== undefined && one.repository === other.repository);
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
