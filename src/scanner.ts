import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";
import * as vscode from "vscode";
import { observe, setForwardMark, validSnapshot, type Snapshot } from "./listeners";

export type ScannerMessage =
  | { type: "snapshot"; data: Snapshot }
  | { type: "error" | "info"; message: string };

/** Streams from the scanner binary and keeps the latest message for a view that mounts late. */
export class Scanner {
  latest: ScannerMessage | undefined;
  private child: ChildProcess | undefined;

  /** `onChange` also runs without a message, when a stop or restart leaves nothing known. */
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly onChange: (message?: ScannerMessage) => void
  ) {}

  get running(): boolean {
    return this.child !== undefined;
  }

  /** The newest frame. An error, an exit or a stop leaves none. */
  get snapshot(): Snapshot | undefined {
    return this.latest?.type === "snapshot" ? this.latest.data : undefined;
  }

  start() {
    this.stop();

    const cfg = vscode.workspace.getConfiguration("harbour");
    const binPath = resolveBinary(this.context, cfg.get<string>("binaryPath") ?? "");
    if (!binPath) {
      this.publish({
        type: "error",
        message:
          "Port Harbour binary not found. Build it with `cargo build --release` in the `rust/` folder, or set `harbour.binaryPath` in settings."
      });
      return;
    }

    const args = ["--stream", "--interval", String(cfg.get<number>("intervalMs") ?? 1000)];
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
        const snapshot = JSON.parse(line);
        if (!validSnapshot(snapshot)) return;
        observe(snapshot, this.snapshot);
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

  stop() {
    const previous = this.child;
    this.child = undefined;
    this.latest = undefined;
    this.onChange();
    try {
      previous?.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }

  /** Marks belong to the latest frame, so publishing it again shows them in every view. */
  mark(row: Parameters<typeof setForwardMark>[1]) {
    const { latest } = this;
    if (latest?.type === "snapshot" && setForwardMark(latest.data, row)) this.publish(latest);
  }

  private publish(message: ScannerMessage) {
    this.latest = message;
    this.onChange(message);
  }
}

function resolveBinary(context: vscode.ExtensionContext, configured: string): string | undefined {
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
