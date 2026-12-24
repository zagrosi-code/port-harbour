import * as vscode from "vscode";

export interface Details {
  detail?: string;
  /** Runs as soon as this question is closed, and not at all if it was never asked. */
  answered?: () => void;
}

/** Asks before something stops. One question at a time: a second would cover the first. */
export class Questions {
  private open = false;

  /** Whether the answer was yes. VS Code adds the button that says no. */
  async ask(question: string, yes: string, { detail, answered }: Details = {}): Promise<boolean> {
    if (this.open) return false;
    this.open = true;
    try {
      return (await vscode.window.showWarningMessage(question, { modal: true, ...(detail && { detail }) }, yes)) === yes;
    } finally {
      this.open = false;
      answered?.();
    }
  }
}
