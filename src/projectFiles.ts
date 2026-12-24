// Reads some files of a project, which can come from a stranger: within limits, and never where a link leads.
import { constants, open, opendir } from "node:fs/promises";
import * as path from "node:path";

export const DEEPEST = 4;
const MOST_FOLDERS = 1000;
const MOST_FILES = 100;
const MOST_BYTES = 256 * 1024;

/** What a project keeps there was written by others or by a program. Hidden folders are passed over, too. */
const PASSED_OVER = new Set(["node_modules", "bower_components", "vendor", "venv", "dist", "build", "out", "target", "coverage"]);

interface ProjectFile {
  /** From the top of the project, with slashes. */
  path: string;
  text: string;
}

/**
 * The text of all files whose names are wanted, those nearest to the top first. `isPartial` tells that something was left
 * out: beyond the limits, unreadable, or not there before `end`, a time of `performance.now()`.
 */
export async function projectFiles(root: string, isWanted: (name: string) => boolean, end: number) {
  const late = new Promise<undefined>((resolve) => { setTimeout(() => resolve(undefined), Math.max(0, end - performance.now())).unref(); });
  let isPartial = false;
  const read = async <T>(task: () => Promise<T | undefined>) => {
    const found = performance.now() < end ? await Promise.race([task().catch(() => undefined), late]) : undefined;
    isPartial ||= found === undefined;
    return found;
  };
  const files: ProjectFile[] = [];
  const folders = [""];
  // The folders that are found on the way join the end of the row.
  for (const folder of folders) {
    const found = await read(() => entriesOf(path.join(root, folder), isWanted, end));
    for (const name of found?.files ?? []) {
      const file = path.posix.join(folder, name);
      const text = files.length < MOST_FILES ? await read(() => readText(path.join(root, file))) : undefined;
      if (text === undefined) isPartial = true;
      else files.push({ path: file, text });
    }
    if (folder.split("/").length >= DEEPEST) continue;
    for (const name of found?.folders ?? []) {
      if (folders.length < MOST_FOLDERS) folders.push(path.posix.join(folder, name));
      else isPartial = true;
    }
  }
  return { files, isPartial };
}

/** The wanted files and the folders in one, by their names. A link is neither. */
async function entriesOf(folder: string, isWanted: (name: string) => boolean, end: number) {
  const files: string[] = [];
  const folders: string[] = [];
  for await (const entry of await opendir(folder, { bufferSize: 256 })) {
    if (performance.now() >= end) return undefined;
    if (entry.isFile() && isWanted(entry.name)) files.push(entry.name);
    if (entry.isDirectory() && !entry.name.startsWith(".") && !PASSED_OVER.has(entry.name)) folders.push(entry.name);
  }
  return { files: files.sort(), folders: folders.sort() };
}

/** Whoever puts a link or a pipe in place of the file at this moment gets nowhere either. */
async function readText(file: string) {
  // Windows has no such links and pipes, and node no such flags there.
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const found = await handle.stat();
    return found.isFile() && found.size <= MOST_BYTES ? await handle.readFile("utf8") : undefined;
  } finally {
    await handle.close();
  }
}
