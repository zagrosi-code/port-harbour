import { execFile, spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import * as vscode from "vscode";
import { observe, parseSnapshot, setForwardMark, type Snapshot } from "./listeners";

type ScannerMessage =
  | { type: "snapshot"; data: Snapshot }
  | { type: "error" | "info"; message: string };

const run = promisify(execFile);
const SCAN_SECONDS = 10;
const SILENT = `the scanner did not answer within ${SCAN_SECONDS} seconds`;
/** How often it looks while no view is open and nobody waits for a server. */
const UNSEEN_INTERVAL_MS = 5000;
const BINARY_MISSING =
  "Port Harbour binary not found. Build it with `cargo build --release` in the `rust/` folder, or set `harbour.binaryPath` in settings.";

/** Streams from the scanner binary and keeps the latest message for a view that mounts late. */
export class Scanner {
  latest: ScannerMessage | undefined;
  /** The newest frame, streamed or not. It outlives a stream, and the next frame takes over its marks. */
  known: Snapshot | undefined;
  /** The time of the first frame of the running stream. */
  since: number | undefined;
  private child: ChildProcess | undefined;
  /** Whether somebody looks at what it finds, or waits for it. */
  private isSeen = true;
  /** Whoever waits for the next word of the stream. */
  private waiting: ((message: ScannerMessage) => void)[] = [];

  /**
   * `judge` marks the rows of every frame. `onChange` also runs without a message, when a stop or restart leaves nothing
   * of what was known.
   */
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly judge: (snapshot: Snapshot) => void,
    private readonly onChange: (message?: ScannerMessage) => void
  ) {}

  get running(): boolean {
    return this.child !== undefined;
  }

  /** The newest frame of a running stream. An error, an exit or a stop leaves none. */
  get live(): Snapshot | undefined {
    return this.latest?.type === "snapshot" ? this.latest.data : undefined;
  }

  /** What listens now: the streamed frame, or one scan while no view keeps the stream fresh. No view shows that scan. */
  async current(): Promise<Snapshot> {
    const { live } = this;
    if (live && this.isSeen) return live;
    const scanned = await this.scan();
    // A stream that answered during the scan is newer.
    return this.live && this.live !== live ? this.live : (this.known = scanned);
  }

  /** Waits for the next frame of the stream, which has to run or to be started right after this. */
  next(): Promise<void> {
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error(SILENT)), SCAN_SECONDS * 1000);
      this.waiting.push((message) => {
        clearTimeout(late);
        if (message.type === "snapshot") resolve();
        else reject(new Error(message.message));
      });
    });
  }

  /** Scans once, starting now, also while a stream runs. Only the caller sees the result. */
  async scan(...flags: string[]): Promise<Snapshot> {
    const binPath = resolveBinary(this.context);
    if (!binPath) throw new Error(BINARY_MISSING);
    const { stdout } = await run(binPath, ["--once", ...flags], {
      // Unlike `timeout`, this also gives up on a scanner that does not end when told to.
      signal: AbortSignal.timeout(SCAN_SECONDS * 1000), maxBuffer: 16 * 1024 * 1024, windowsHide: true
    }).catch((err: Error) => {
      throw err.name === "AbortError" ? new Error(SILENT) : err;
    });
    const snapshot = this.read(stdout);
    if (!snapshot) throw new Error("the scanner did not send a snapshot");
    return snapshot;
  }

  /** Every frame takes over the marks and times of the rows it continues, and gets those that go by all of it. */
  private read(text: string): Snapshot | undefined {
    const snapshot = parseSnapshot(text);
    if (!snapshot) return undefined;
    observe(snapshot, this.known);
    this.judge(snapshot);
    return snapshot;
  }

  /** Lets it run, and look less often if nobody sees it or waits for it. Only a new process has another rhythm. */
  keep(isSeen: boolean) {
    if (this.running && isSeen === this.isSeen) return;
    this.isSeen = isSeen;
    this.start();
  }

  start() {
    this.end();

    const binPath = resolveBinary(this.context);
    if (!binPath) {
      this.publish({ type: "error", message: BINARY_MISSING });
      return;
    }

    const cfg = vscode.workspace.getConfiguration("harbour");
    const interval = Math.max(cfg.get<number>("intervalMs") ?? 1000, this.isSeen ? 0 : UNSEEN_INTERVAL_MS);
    const args = ["--stream", "--interval", String(interval)];
    if (cfg.get<boolean>("showAll")) args.push("--all");

    let scanner;
    try {
      scanner = spawn(binPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      this.publish({ type: "error", message: `Failed to spawn scanner: ${(err as Error).message}` });
      return;
    }

    this.child = scanner;
    const lines = createInterface({ input: scanner.stdout });
    lines.on("line", (line: string) => {
      if (this.child !== scanner || !line.trim()) return;
      try {
        const snapshot = this.read(line);
        if (!snapshot) return;
        this.known = snapshot;
        this.publish({ type: "snapshot", data: snapshot });
      } catch {
        console.error("[harbour] invalid scanner JSON");
      }
    });
    scanner.stderr.on("data", (chunk: Buffer) => {
      if (this.child === scanner) console.error("[harbour scanner]", chunk.toString());
    });
    scanner.on("error", (err) => {
      if (this.child !== scanner) return;
      this.child = undefined;
      this.publish({ type: "error", message: `Scanner error: ${err.message}` });
    });
    // close follows stdout EOF, so the final snapshot arrives before the exit notice.
    scanner.on("close", (code, signal) => {
      if (this.child !== scanner) return;
      this.child = undefined;
      this.publish({ type: "info", message: `Scanner exited (code=${code}, signal=${signal ?? "none"})` });
    });
  }

  /** Ends the stream for good, unlike a restart, so whoever waits for its next word gets none. */
  stop() {
    this.end();
    this.answer({ type: "info", message: "the scanner was stopped" });
  }

  private end() {
    const { child: previous, live } = this;
    this.child = undefined;
    this.latest = undefined;
    this.since = undefined;
    if (live) this.onChange();
    try {
      previous?.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }

  mark(message: Record<string, unknown>) {
    if (this.live && setForwardMark(this.live, message)) this.review();
  }

  /** Marks belong to the latest frame, so publishing it again shows them in every view. */
  review() {
    if (!this.live) return;
    this.judge(this.live);
    this.publish({ type: "snapshot", data: this.live });
  }

  private publish(message: ScannerMessage) {
    this.latest = message;
    this.since = message.type === "snapshot" ? this.since ?? message.data.ts : undefined;
    this.onChange(message);
    this.answer(message);
  }

  private answer(message: ScannerMessage) {
    for (const tell of this.waiting.splice(0)) tell(message);
  }
}

function resolveBinary(context: vscode.ExtensionContext): string | undefined {
  const configured = vscode.workspace.getConfiguration("harbour").get<string>("binaryPath");
  if (configured) {
    if (configured === "portharbour" || configured === "portharbour.exe") return configured;
    return fs.existsSync(configured) ? configured : undefined;
  }
  const bundled = path.join(context.extensionPath, "bin", platformBinaryName());
  const localBuild = path.join(context.extensionPath, "rust", "target", "release", binaryName());
  const candidates = context.extensionMode === vscode.ExtensionMode.Development ? [localBuild, bundled] : [bundled];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function binaryName(): string {
  return process.platform === "win32" ? "portharbour.exe" : "portharbour";
}

function platformBinaryName(): string {
  const suffix = process.platform === "win32" ? ".exe" : "";
  return `portharbour-${process.platform}-${process.arch}${suffix}`;
}
