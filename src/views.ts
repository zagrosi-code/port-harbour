import * as fs from "node:fs";
import * as vscode from "vscode";

export const SIDEBAR_VIEW_ID = "harbour.sidebar";

const PANEL = { type: "harbour.panel", title: "Port Harbour" };
/** VS Code gives the type of a panel back with a word of its own in front. */
const GIVEN_TYPE = /^(mainThreadWebview-)?harbour\.panel$/;

export type HarbourView = vscode.WebviewPanel | vscode.WebviewView;

interface ViewEvents {
  onMessage(view: HarbourView, message: unknown): void;
  /** A view mounted without a command, or the sidebar came back into sight. */
  onShown(): void;
  onVisibility(view: HarbourView): void;
  onGone(): void;
}

/** The editor panel and the Activity Bar view. Either may be missing, and both show the same harbour. */
export class Views implements vscode.WebviewViewProvider {
  private panel: vscode.WebviewPanel | undefined;
  private sidebar: vscode.WebviewView | undefined;

  constructor(private readonly extensionUri: vscode.Uri, private readonly events: ViewEvents) {}

  get mounted(): HarbourView[] {
    return [this.panel, this.sidebar].filter((view) => view !== undefined);
  }

  showPanel(viewColumn: vscode.ViewColumn = vscode.ViewColumn.Active, preserveFocus = false) {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      return;
    }
    const { abandoned } = this;
    const panel = vscode.window.createWebviewPanel(PANEL.type, PANEL.title, { viewColumn, preserveFocus }, {
      ...this.webviewOptions(),
      retainContextWhenHidden: true
    });
    this.panel = panel;
    this.connect(panel);
    panel.onDidChangeViewState?.(() => this.events.onVisibility(panel));
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.events.onGone();
    });
    this.closeTabs(abandoned);
  }

  /** Puts a new panel into the place of an abandoned one, as soon as that is in front. */
  takeOver(isStarting: boolean) {
    const tab = this.abandoned.find(({ isActive }) => isActive);
    if (!tab) return;
    const { group, isPinned } = tab;
    // At the start the keyboard may be anywhere. Later it follows whoever has chosen the tab.
    this.showPanel(group.viewColumn, isStarting || !group.isActive);
    // This pins whatever is in front where the user works.
    if (isPinned && group.isActive) void vscode.commands.executeCommand("workbench.action.pinEditor");
    this.events.onShown();
  }

  async showSidebar() {
    await vscode.commands.executeCommand("workbench.view.extension.port-harbour");
    await vscode.commands.executeCommand(`${SIDEBAR_VIEW_ID}.focus`);
    this.sidebar?.show(false);
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.sidebar = view;
    view.title = "Harbour";
    const messages = this.connect(view);

    view.onDidDispose(() => {
      messages.dispose();
      if (this.sidebar === view) this.sidebar = undefined;
      this.events.onGone();
    });
    view.onDidChangeVisibility(() => {
      this.events.onVisibility(view);
      if (view.visible) this.events.onShown();
    });
    this.events.onShown();
  }

  post(view: HarbourView, message: unknown) {
    view.webview.postMessage(message).then(undefined, (err) => {
      console.error("[harbour] failed to post webview message", err);
    });
  }

  broadcast(message: unknown) {
    for (const view of this.mounted) this.post(view, message);
  }

  /** Gives a view the keyboard, unless it is gone. */
  focus(view: HarbourView) {
    if (view === this.panel) this.panel.reveal();
    if (view === this.sidebar) this.sidebar.show();
  }

  /** Closes the panel, or what is left of one. */
  closePanel() {
    if (this.panel) this.panel.dispose();
    else this.closeTabs(this.abandoned);
  }

  dispose() {
    this.panel?.dispose();
    this.panel = undefined;
    this.sidebar = undefined;
  }

  /** The tabs that stay open when VS Code restarts its extensions. Nobody answers the pages in them any more. */
  private get abandoned(): vscode.Tab[] {
    // Our own tab looks just like them.
    if (this.panel) return [];
    return vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ label, input }) =>
      label === PANEL.title && input instanceof vscode.TabInputWebview && GIVEN_TYPE.test(input.viewType));
  }

  private closeTabs(tabs: vscode.Tab[]) {
    if (!tabs.length) return;
    vscode.window.tabGroups.close(tabs, true).then(undefined, (err) => {
      console.error("[harbour] failed to close an old tab", err);
    });
  }

  /** Listens before the page loads, so its first message is not lost. */
  private connect(view: HarbourView): vscode.Disposable {
    const messages = view.webview.onDidReceiveMessage((message: unknown) => {
      if (this.mounted.includes(view)) this.events.onMessage(view, message);
    });
    view.webview.options = this.webviewOptions();
    view.webview.html = this.renderHtml(view.webview);
    return messages;
  }

  private webviewOptions(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "out", "webview"),
        vscode.Uri.joinPath(this.extensionUri, "assets")
      ]
    };
  }

  private renderHtml(webview: vscode.Webview): string {
    const webviewRoot = vscode.Uri.joinPath(this.extensionUri, "out", "webview");
    const indexPath = vscode.Uri.joinPath(webviewRoot, "index.html").fsPath;
    if (!fs.existsSync(indexPath)) return FALLBACK_HTML;

    const baseUri = webview.asWebviewUri(webviewRoot).toString();
    const html = fs.readFileSync(indexPath, "utf8").replace(/(href|src)="([^"]+)"/g, (m, attr, val) => {
      if (val.startsWith("http") || val.startsWith("data:") || val.startsWith("vscode-")) return m;
      return `${attr}="${baseUri}/${val.startsWith("/") ? val.slice(1) : val}"`;
    });
    const { cspSource } = webview;
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} data: blob:; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource}; font-src ${cspSource};">`;
    return html.replace("<head>", `<head>\n${csp}`);
  }
}

/** Tells the views something whenever it has changed. A view that comes later is told by `Harbour.replay`. */
export class Bulletin {
  /** What was told last, as text. */
  private last: string;

  /** `first` is what every view takes for granted. */
  constructor(private readonly harbour: { views: Views }, first: object) {
    this.last = JSON.stringify(first);
  }

  post(message: object) {
    const text = JSON.stringify(message);
    if (text !== this.last) this.harbour.views.broadcast(message);
    this.last = text;
  }
}

const FALLBACK_HTML = `<!doctype html>
<html><body style="background:#0b1422;color:#f7ecd0;font:13px/20px var(--vscode-font-family,sans-serif);padding:24px">
<h1 style="color:#ffb84d;font-size:20px">Port Harbour</h1>
<p>The webview bundle is missing. Run <code>npm install</code> and <code>npm run build</code> in the project root.</p>
</body></html>`;
