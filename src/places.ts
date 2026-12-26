// Where folders really are, and which of them belong together.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import * as path from "node:path";
import type * as vscode from "vscode";

/** Where a folder really is, whatever links or letters led to it, and what Git has there. */
export interface Place {
  path: string;
  /** The top folder of its clone or worktree. */
  tree?: string;
  /** The repository that a clone shares with all its worktrees. */
  repository?: string;
}

/** What cannot be looked up is not known. */
export async function attempt<T>(look: () => Promise<T>): Promise<T | undefined> {
  try {
    return await look();
  } catch {
    return undefined;
  }
}

/** What comes of some work, unless that takes longer than this. */
export function inTime<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([work, new Promise<undefined>((resolve) => { setTimeout(() => resolve(undefined), ms).unref(); })]);
}

/** For what may be missing. Any other error means that nobody can tell. */
export function unlessMissing(err: NodeJS.ErrnoException): undefined {
  if (err.code !== "ENOENT" && err.code !== "ENOTDIR") throw err;
}

export async function placesOf({ scheme, fsPath }: vscode.Uri) {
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

export async function placeOf(folder: string): Promise<Place> {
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
export function belongTogether(one: Place, other: Place) {
  return areNested(one, other) || (one.repository !== undefined && one.repository === other.repository);
}

/** Whether a client of one speaks for the other. A clone is one project with many parts, and each worktree is other work. */
export function areServedTogether(one: Place, other: Place) {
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
export function isInstalled({ path: folder, repository = folder }: Place, home: string) {
  return PROGRAMS.test(repository) || (holds(home, repository) && PROGRAMS_AT_HOME.test(path.relative(home, repository)));
}
