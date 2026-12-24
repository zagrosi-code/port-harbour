import type { Readable } from "node:stream";
import * as vscode from "vscode";
import type { DockerContainer } from "./docker";
import { followLogs, whyFailed } from "./dockerCli";

/** Lines wait this long for the other stream, which may hold earlier ones. */
const GATHER_MS = 50;
/** Characters per write. VS Code cannot slow an extension's terminal down, so a log that pours has to wait. */
const MOST_WAITING = 100_000;

/** The logs that are followed, each in a terminal of its own. */
export class ContainerLogs {
  private readonly followed = new Map<string, { log: LogTerminal; terminal: vscode.Terminal }>();

  follow({ id, name }: DockerContainer) {
    const known = this.followed.get(id);
    if (known && !known.log.ended) {
      known.terminal.show();
      return;
    }
    known?.terminal.dispose();
    const log = new LogTerminal(id, () => {
      if (this.followed.get(id)?.log === log) this.followed.delete(id);
    });
    const terminal = vscode.window.createTerminal({ name: `Logs: ${name}`, pty: log });
    this.followed.set(id, { log, terminal });
    terminal.show();
  }

  /** Ends every docker process. The terminals keep what they show. */
  dispose() {
    for (const { log } of this.followed.values()) log.stop();
  }
}

/** Shows what a container printed. It has no `handleInput`, so nothing in a log can type. */
class LogTerminal implements vscode.Pseudoterminal {
  ended = false;
  private stopped = false;
  private readonly writer = new vscode.EventEmitter<string>();
  readonly onDidWrite = this.writer.event;
  private docker: ReturnType<typeof followLogs> | undefined;
  private lines: { time: string; text: string }[] = [];
  private newest = "";
  private waiting = 0;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly id: string, private readonly onClose: () => void) {}

  open() {
    if (this.stopped) {
      this.end("End of the log.");
      return;
    }
    this.docker = followLogs(this.id);
    this.read(this.docker.stdout);
    this.read(this.docker.stderr);
    this.docker.on("error", (err) => this.end(whyFailed(err)));
    this.docker.on("close", () => this.end("End of the log."));
  }

  close() {
    this.stop();
    this.onClose();
  }

  stop() {
    this.stopped = true;
    this.docker?.kill("SIGTERM");
  }

  private read(stream: Readable) {
    let rest = "";
    stream.setEncoding("utf8");
    stream.on("data", (text: string) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) this.add(line);
      if (rest.length > MOST_WAITING) {
        this.add(rest);
        rest = "";
      }
      this.waiting += text.length;
      if (this.waiting > MOST_WAITING) {
        this.docker?.stdout.pause();
        this.docker?.stderr.pause();
      }
      this.timer ??= setTimeout(() => this.write(), GATHER_MS);
    });
    stream.on("end", () => {
      if (rest) this.add(rest);
    });
  }

  /** Every line of a log starts with its time. What has none is Docker's own word on what came before. */
  private add(line: string) {
    const [stamp = "", time = this.newest] = /^(\d{4}-\d\d-\d\dT[\d:.]+\S*) ?/.exec(line) ?? [];
    if (time > this.newest) this.newest = time;
    this.lines.push({ time, text: colourOnly(line.slice(stamp.length)) });
  }

  private write() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const lines = this.lines.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    this.lines = [];
    this.waiting = 0;
    if (lines.length) this.writer.fire(lines.map(({ text }) => text + "\r\n").join(""));
    this.docker?.stdout.resume();
    this.docker?.stderr.resume();
  }

  private end(why: string) {
    if (this.ended) return;
    this.ended = true;
    this.write();
    this.writer.fire(`\x1b[0;2m${why}\x1b[0m\r\n`);
  }
}

/** A log may colour its text. Anything more could rename the terminal, erase it or fill the clipboard. */
function colourOnly(line: string) {
  return line
    .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\x07\x1b\r]*(?:\x07|\x1b\\)?|[ -/]*[0-~])/g, (code) => (/^\x1b\[[\d;:]*m$/.test(code) ? code : ""))
    .replace(/\x1b(?!\[[\d;:]*m)|[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f-\x9f]/g, "");
}
