import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { fields, isText } from "./fields";
import { attempt, inTime, unlessMissing, type Place } from "./places";
import { readText } from "./projectFiles";
import { isRunning } from "./stop";
import { uptime } from "./uptime";

const MINUTE = 60_000;
/** How long the file of a window that crashed stays there. */
const KEPT = 60 * MINUTE;
/** Nobody waits any longer for the storage. On a drive that is gone it may never answer. */
const WAIT_MS = 2000;
const ASKING = "look for other windows";
/** Another version may leave word in another way. */
const FORMAT = 1;

// Whatever lies there can be from anybody, so it is read within limits.
const NAME = /^[\da-f-]{36}\.(json|tmp)$/;
const MOST_WINDOWS = 100;
const MOST_PLACES = 200;
const MOST_BYTES = 64 * 1024;

/** What a window has left for the others. */
interface Word {
  pid: number;
  /** When, by the computer's uptime. That is the same for all processes, and nobody can set it. */
  at: number;
  places: Place[];
}

/**
 * What the windows of one user on one computer know of each other: where their folders are. Each leaves word of that in
 * the extension's own storage, renews it every minute and takes it back when it closes. An older Port Harbour leaves
 * none, and another editor has a storage of its own.
 */
export class OtherWindows {
  private readonly folder: string;
  /** Not the number of the process, which can be the same in two containers that share a home. */
  private readonly name = randomUUID();
  private places: readonly Place[] = [];
  /**
   * The last turns in which this window has renewed its word, the oldest first. A word from before them is one that nobody
   * renews any more. While the computer sleeps or the disk is full, no window can renew any, and that makes none old. A new
   * window calls none old before its third turn. One without a folder has no word, and calls no server left over.
   */
  private turns: readonly number[] = [0, 0, 0];
  private readonly timer: NodeJS.Timeout;
  /** One word is written after the other. */
  private writing = Promise.resolve();
  private isAsking = false;
  /** The last word of each other window, by its file. */
  private heard = new Map<string, Word>();
  private isClosed = false;
  private readonly faults = new Set<string>();

  /** `onTurn` runs every minute, for whatever has come into the folders since. */
  constructor(storage: string, onTurn: () => void) {
    this.folder = path.join(storage, "windows");
    this.timer = setInterval(() => {
      this.renew();
      onTurn();
    }, MINUTE);
    this.timer.unref();
  }

  /** Leaves word of where the folders of this window are, each with what is linked into it. */
  tell(folders: readonly (readonly Place[])[]) {
    // If there is no room for all, a link is left out first.
    const places = [...folders.flatMap((places) => places.slice(0, 1)), ...folders.flatMap((places) => places.slice(1))];
    if (isDeepStrictEqual(places, this.places)) return;
    this.places = places;
    this.renew();
  }

  /** Where the folders of all the others are. Without an answer, the last word of each counts for as long as it runs. */
  async ask(): Promise<Place[]> {
    if (!this.isAsking) {
      await inTime(this.listen(), WAIT_MS);
      // An answer that comes late does for the next time.
      if (this.isAsking) this.report(ASKING, { code: "ETIMEDOUT" });
    }
    return [...this.heard.values()].filter(({ pid }) => isRunning(pid)).flatMap(({ places }) => places);
  }

  /** Only once at a time, because each that waits for a drive blocks a thread of VS Code's. */
  private async listen() {
    this.isAsking = true;
    // However long the answer takes, it is judged by the turns before the question.
    const [oldest] = this.turns;
    try {
      const files = await this.list();
      // Without the folder nobody answers. It is not there before the first word, nor where a drive has gone.
      if (!files) return;
      const heard = new Map<string, Word>();
      for (const file of files) {
        const read = await attempt(() => readWord(file));
        // One from the future was left before the computer started.
        const isOld = read && (read.at < oldest || read.at > uptime() + MINUTE);
        // One that cannot be read counts as it was.
        const word = read ?? this.heard.get(file);
        if (word && !isOld) heard.set(file, word);
        if (!word || !isRunning(word.pid)) await attempt(() => clear(file));
      }
      this.heard = heard;
    } catch (err) {
      this.report(ASKING, err);
    } finally {
      this.isAsking = false;
    }
  }

  /** Takes the word back after whatever is still being written. A window that closes waits for that. */
  async dispose() {
    clearInterval(this.timer);
    this.isClosed = true;
    await inTime(this.writing.then(() => this.takeBack()), WAIT_MS);
  }

  private async list(): Promise<string[] | undefined> {
    const entries = await readdir(this.folder, { withFileTypes: true }).catch(unlessMissing);
    return entries?.filter((entry) => entry.isFile() && NAME.test(entry.name) && !entry.name.startsWith(this.name))
      .slice(0, MOST_WINDOWS).map(({ name }) => path.join(this.folder, name));
  }

  private renew() {
    this.writing = this.writing.then(() => this.write()).catch((err) => this.report("leave word for other windows", err));
  }

  private async write() {
    if (this.isClosed) return;
    const [file, draft] = this.files;
    if (!this.places.length) {
      await rm(file, { force: true });
      return;
    }
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    // The file takes its place as a whole, so nobody reads half a word.
    await writeFile(draft, wordOf(this.places), { mode: 0o600 });
    await replace(file, draft);
    // A minute has one turn, however many words are written in it, such as all that have waited for a disk that hung. It can
    // be a little shorter, because one write takes longer than another, and some systems count whole seconds.
    const now = uptime();
    if (now - this.turns[2] > 0.9 * MINUTE) this.turns = [...this.turns.slice(1), now];
  }

  private async takeBack() {
    try {
      for (const file of this.files) await rm(file, { force: true });
    } catch (err) {
      this.report("take back the word for other windows", err);
    }
  }

  private get files() {
    return ["json", "tmp"].map((ending) => path.join(this.folder, `${this.name}.${ending}`));
  }

  /** Tells of each fault once, and only its code, because the text of the error names a folder. */
  private report(what: string, err: unknown) {
    const fault = `[harbour] failed to ${what}: ${(err as NodeJS.ErrnoException).code}`;
    if (!this.faults.has(fault)) console.error(fault);
    this.faults.add(fault);
  }
}

/** For as long as somebody reads the old file, such as another window or a virus scanner, Windows refuses this. */
async function replace(file: string, draft: string) {
  for (let left = 20; left; left--) {
    if (await attempt(() => rename(draft, file).then(() => true))) return;
    await wait(50);
  }
  await rename(draft, file);
}

/** Leaves out the last places until the rest has room. */
function wordOf(places: readonly Place[]): string {
  const told = places.map(({ path, repository }) => ({ path, repository }));
  const text = JSON.stringify({ format: FORMAT, pid: process.pid, at: uptime(), places: told });
  return Buffer.byteLength(text) <= MOST_BYTES ? text : wordOf(places.slice(0, places.length / 2));
}

/** Its paths are only compared and never opened, so a false one can spare a server and do nothing else. */
async function readWord(file: string): Promise<Word | undefined> {
  const { format, pid, at, places } = fields(JSON.parse(await readText(file, MOST_BYTES) ?? "null"));
  const isWord = format === FORMAT && typeof pid === "number" && Number.isInteger(pid) && pid > 0 && typeof at === "number"
    && Array.isArray(places);
  return isWord ? { pid, at, places: places.slice(0, MOST_PLACES).flatMap(placeIn) } : undefined;
}

function placeIn(value: unknown): Place[] {
  const { path: at, repository } = fields(value);
  const isPlace = isPath(at) && (repository === undefined || isPath(repository));
  return isPlace ? [{ path: at, repository }] : [];
}

function isPath(value: unknown): value is string {
  return isText(value) && path.isAbsolute(value);
}

/** Removes what a window has left that crashed some time ago. */
async function clear(file: string) {
  const { mtimeMs } = await stat(file);
  if (Date.now() - mtimeMs > KEPT) await rm(file, { force: true });
}
