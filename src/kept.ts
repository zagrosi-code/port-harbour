import type * as vscode from "vscode";

/** Has VS Code keep something with the workspace of this window, so that it outlives a reload. */
export function keep(context: vscode.ExtensionContext, key: string, value: unknown) {
  context.workspaceState?.update(key, value).then(undefined, (err) => {
    console.error(`[harbour] failed to keep ${key}`, err);
  });
}
