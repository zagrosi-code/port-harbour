import * as vscode from "vscode";
import { observe, setForwardMark, validSnapshot, type Snapshot, type SocketRow } from "./listeners";
import { spawn, ChildProcess } from "node:child_process";
import * as path from "node:path";
import { createInterface } from "node:readline";
import * as fs from "node:fs";
import { DockerScanner, type DockerSnapshot } from "./dockerScanner";

const PANEL_VIEW_TYPE = "harbour.panel";
const SIDEBAR_VIEW_ID = "harbour.sidebar";
const OPEN_PANEL_COMMAND = "harbour.show";
const OPEN_SIDEBAR_COMMAND = "harbour.openSidebar";

let panel: vscode.WebviewPanel | undefined;
let sidebarView: vscode.WebviewView | undefined;
let child: ChildProcess | undefined;
let docker: DockerScanner | undefined;
let closed = false;
let muted = false;
type ScannerMessage =
  | { type: "snapshot"; data: Snapshot }
  | { type: "error" | "info"; message: string };
let latestScanner: ScannerMessage | undefined;
// A modal can outlive several scans. Any observed gap invalidates consent.
let pendingKill: { pid: number; owner: SocketRow } | undefined;
let latestDocker: { type: "docker_snapshot"; data: DockerSnapshot } | undefined;

export function activate(context: vscode.ExtensionContext) {
  muted = context.globalState?.get<boolean>("harbour.muted") ?? false;
  const statusBarItem = vscode.window.createStatusBarItem(
    "port-harbour.open",
    vscode.StatusBarAlignment.Left,
    90
  );
  statusBarItem.name = "Port Harbour";
  statusBarItem.text = "$(plug) Port Harbour";
  statusBarItem.tooltip = "Open Port Harbour";
  statusBarItem.command = OPEN_SIDEBAR_COMMAND;
  statusBarItem.show();

  context.subscriptions.push(
    vscode.commands.registerCommand(OPEN_PANEL_COMMAND, () => showPanel(context)),
    vscode.commands.registerCommand(OPEN_SIDEBAR_COMMAND, () => openSidebar(context)),
    vscode.commands.registerCommand("harbour.toggleMute", () => setMuted(context, !muted)),
    vscode.commands.registerCommand("harbour.close", closeHarbour),
    vscode.window.registerWebviewViewProvider(
      SIDEBAR_VIEW_ID,
      new HarbourSidebarProvider(context),
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    statusBarItem
  );
}

export function deactivate() {
  panel?.dispose();
  panel = undefined;
  sidebarView = undefined;
  stopScannersIfIdle();
}

function syncControls() {
  if (panel) sendControls(panel.webview, panel.visible);
  if (sidebarView) sendControls(sidebarView.webview, sidebarView.visible);
}

function sendControls(webview: vscode.Webview, visible: boolean) {
  post(webview, { type: "controls", muted, visible, closed, remote: vscode.env.remoteName });
}

function setMuted(context: vscode.ExtensionContext, value: boolean) {
  muted = value;
  syncControls();
  return context.globalState.update("harbour.muted", muted);
}

function closeHarbour() {
  closed = true;
  panel?.dispose();
  stopScannersIfIdle();
  // VS Code owns the sidebar. Leave a reopen button without hiding unrelated views.
  syncControls();
}

function reopen() {
  if (!closed) return;
  closed = false;
  syncControls();
}

function showPanel(context: vscode.ExtensionContext) {
  reopen();
  if (panel) {
    panel.reveal(vscode.ViewColumn.Active);
    ensureScanners(context);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    PANEL_VIEW_TYPE,
    "Port Harbour",
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [
        vscode.Uri.joinPath(context.extensionUri, "out", "webview"),
        vscode.Uri.joinPath(context.extensionUri, "assets")
      ]
    }
  );

  const webview = panel.webview;
  webview.onDidReceiveMessage((msg) => handleWebviewMessage(msg, context, webview));
  configureWebview(webview, context);

  panel.onDidChangeViewState?.(({ webviewPanel }) => sendControls(webview, webviewPanel.visible));
  panel.onDidDispose(() => {
    panel = undefined;
    stopScannersIfIdle();
  });

  ensureScanners(context);
}

async function openSidebar(context: vscode.ExtensionContext) {
  reopen();
  try {
    await vscode.commands.executeCommand("workbench.view.extension.port-harbour");
    await vscode.commands.executeCommand(`${SIDEBAR_VIEW_ID}.focus`);
    sidebarView?.show(false);
    ensureScanners(context);
  } catch (err) {
    console.error("[harbour] failed to open sidebar", err);
    showPanel(context);
  }
}

class HarbourSidebarProvider implements vscode.WebviewViewProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    sidebarView = webviewView;
    webviewView.title = "Harbour";
    const messageDisposable = webviewView.webview.onDidReceiveMessage((msg) =>
      handleWebviewMessage(msg, this.context, webviewView.webview)
    );
    configureWebview(webviewView.webview, this.context);

    webviewView.onDidDispose(() => {
      messageDisposable.dispose();
      if (sidebarView === webviewView) {
        sidebarView = undefined;
      }
      stopScannersIfIdle();
    });

    webviewView.onDidChangeVisibility(() => {
      sendControls(webviewView.webview, webviewView.visible);
      if (webviewView.visible) {
        ensureScanners(this.context);
      }
    });

    ensureScanners(this.context);
  }
}

function configureWebview(webview: vscode.Webview, context: vscode.ExtensionContext) {
  webview.options = {
    enableScripts: true,
    localResourceRoots: [
      vscode.Uri.joinPath(context.extensionUri, "out", "webview"),
      vscode.Uri.joinPath(context.extensionUri, "assets")
    ]
  };
  webview.html = renderHtml(webview, context);
}

function ensureScanners(context: vscode.ExtensionContext) {
  if (closed || (!panel && !sidebarView)) return;
  if (!child) {
    startScanner(context);
  }
  if (!docker) {
    startDocker();
  }
}

function stopScannersIfIdle() {
  if (!closed && (panel || sidebarView)) return;
  killChild();
  docker?.dispose();
  docker = undefined;
  latestDocker = undefined;
}

function startDocker() {
  const cfg = vscode.workspace.getConfiguration("harbour");
  if (cfg.get<boolean>("docker", true) === false) return;
  const intervalMs = cfg.get<number>("dockerIntervalMs") ?? 3000;
  docker = new DockerScanner((msg) => {
    if (msg.type === "snapshot") {
      latestDocker = { type: "docker_snapshot", data: msg.data };
      postToWebviews(latestDocker);
    } else if (msg.type === "event") {
      postToWebviews({ type: "docker_event", data: msg.data });
    }
  }, intervalMs);
  docker.start();
}

function renderHtml(webview: vscode.Webview, context: vscode.ExtensionContext): string {
  const webviewRoot = vscode.Uri.joinPath(context.extensionUri, "out", "webview");
  const indexPath = vscode.Uri.joinPath(webviewRoot, "index.html").fsPath;

  if (!fs.existsSync(indexPath)) {
    return fallbackHtml();
  }

  let html = fs.readFileSync(indexPath, "utf8");
  const baseUri = webview.asWebviewUri(webviewRoot).toString();
  html = html.replace(/(href|src)="([^"]+)"/g, (m, attr, val) => {
    if (val.startsWith("http") || val.startsWith("data:") || val.startsWith("vscode-")) {
      return m;
    }
    const trimmed = val.startsWith("/") ? val.slice(1) : val;
    return `${attr}="${baseUri}/${trimmed}"`;
  });
  const cspSource = webview.cspSource;
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} data: blob:; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource}; font-src ${cspSource};">`;
  html = html.replace("<head>", `<head>\n${csp}`);
  return html;
}

function fallbackHtml(): string {
  return `<!doctype html>
<html><body style="background:#080418;color:#0ff;font-family:monospace;padding:24px">
<h1 style="color:#ff00aa">Port Harbour</h1>
<p>The webview bundle is missing. Run <code>npm install</code> and <code>npm run build</code> in the project root.</p>
</body></html>`;
}

function startScanner(context: vscode.ExtensionContext) {
  killChild();

  const cfg = vscode.workspace.getConfiguration("harbour");
  const binPath = resolveBinary(context, cfg.get<string>("binaryPath") ?? "");
  if (!binPath) {
    publishScanner({
      type: "error",
      message:
        "Port Harbour binary not found. Build it with `cargo build --release` in the `rust/` folder, or set `harbour.binaryPath` in settings."
    });
    return;
  }

  const args = [
    "--stream",
    "--interval",
    String(cfg.get<number>("intervalMs") ?? 1000)
  ];
  if (cfg.get<boolean>("showAll")) {
    args.push("--all");
  }

  let scanner;
  try {
    scanner = spawn(binPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    publishScanner({ type: "error", message: `Failed to spawn scanner: ${(err as Error).message}` });
    return;
  }

  child = scanner;
  const lines = createInterface({ input: scanner.stdout });
  lines.on("line", (line: string) => {
    if (child !== scanner || !line.trim()) return;
    try {
      const snapshot = JSON.parse(line);
      if (!validSnapshot(snapshot)) return;
      observe(snapshot, latestScanner?.type === "snapshot" ? latestScanner.data : undefined);
      publishScanner({ type: "snapshot", data: snapshot });
    } catch {
      console.error("[harbour] invalid scanner JSON");
    }
  });
  scanner.stderr.on("data", (chunk: Buffer) => {
    if (child === scanner) console.error("[harbour scanner]", chunk.toString());
  });
  scanner.on("error", (err) => {
    if (child !== scanner) return;
    child = undefined;
    publishScanner({ type: "error", message: `Scanner error: ${err.message}` });
  });
  // close follows stdout EOF, so the final snapshot arrives before the exit notice.
  scanner.on("close", (code, signal) => {
    if (child !== scanner) return;
    child = undefined;
    publishScanner({ type: "info", message: `Scanner exited (code=${code}, signal=${signal ?? "none"})` });
  });
}

function validPid(pid: unknown): pid is number {
  return typeof pid === "number" && Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff;
}

function publishScanner(message: ScannerMessage) {
  latestScanner = message;
  if (pendingKill) {
    const { pid, owner } = pendingKill;
    const current = ownerFor(pid);
    if (current?.process !== owner.process || current.user !== owner.user) pendingKill = undefined;
  }
  postToWebviews(message);
}

function post(webview: vscode.Webview, message: unknown) {
  webview.postMessage(message).then(undefined, (err) => {
    console.error("[harbour] failed to post webview message", err);
  });
}

function postToWebviews(message: unknown) {
  if (panel) post(panel.webview, message);
  if (sidebarView) post(sidebarView.webview, message);
}

function handleWebviewMessage(msg: any, context: vscode.ExtensionContext, webview: vscode.Webview) {
  if (!msg || typeof msg !== "object") return;
  if (webview !== panel?.webview && webview !== sidebarView?.webview) return;
  if (msg.type === "syncControls") {
    sendControls(webview, (webview === panel?.webview ? panel.visible : sidebarView?.visible) ?? false);
    return;
  }
  if (msg.type === "reopen") {
    reopen();
    ensureScanners(context);
    return;
  }
  if (closed) return;
  switch (msg.type) {
    case "mute":
      if (typeof msg.muted === "boolean") void setMuted(context, msg.muted);
      break;
    case "close":
      closeHarbour();
      break;
    case "markForward":
      if (latestScanner?.type === "snapshot" && setForwardMark(latestScanner.data, msg)) {
        publishScanner(latestScanner);
      }
      break;
    case "ready":
      if (latestScanner) post(webview, latestScanner);
      if (latestDocker) post(webview, latestDocker);
      break;
    case "restartScanner":
      startScanner(context);
      break;
    case "killPid":
      if (validPid(msg.pid)) killPid(msg.pid);
      break;
  }
}

function ownerFor(pid: number): SocketRow | undefined {
  if (latestScanner?.type !== "snapshot") return;
  // A single process may own many forwards, including a shared editor session.
  const rows = latestScanner.data.conns;
  if (rows.some(row => row.pid === pid && row.forward)) return;
  return rows.find(row => row.pid === pid);
}

function killPid(pid: number) {
  const owner = ownerFor(pid);
  if (!child || !owner || pendingKill) return;
  const request = { pid, owner };
  pendingKill = request;
  vscode.window
    .showWarningMessage(
      `Send SIGTERM to PID ${pid}?`,
      { modal: true },
      "Kill",
      "Cancel"
    )
    .then((choice) => {
      const valid = pendingKill === request;
      if (valid) pendingKill = undefined;
      if (choice !== "Kill") return;
      if (!valid) {
        vscode.window.showInformationMessage(`PID ${pid} changed since confirmation opened. Refresh and try again.`);
        return;
      }
      try {
        process.kill(pid, "SIGTERM");
        vscode.window.showInformationMessage(`SIGTERM sent to PID ${pid}`);
      } catch (err) {
        vscode.window.showErrorMessage(
          `Kill failed: ${(err as Error).message}`
        );
      }
    });
}

function killChild() {
  const previous = child;
  child = undefined;
  latestScanner = undefined;
  pendingKill = undefined;
  try {
    previous?.kill("SIGTERM");
  } catch {
    /* ignore */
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
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function binaryName(): string {
  return process.platform === "win32" ? "portharbour.exe" : "portharbour";
}

function platformBinaryName(): string {
  const suffix = process.platform === "win32" ? ".exe" : "";
  return `portharbour-${process.platform}-${process.arch}${suffix}`;
}
