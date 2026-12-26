import { setTimeout as wait } from "node:timers/promises";
import * as vscode from "vscode";

/** While this is on, our key binding for Escape counts. */
const LIST_OPEN = "harbour.isListOpen";
/** How long after the answer of a list the word can come that Escape has closed it. */
const WORD_MS = 200;

/** Tells the list that was opened last. */
let leave: (() => void) | undefined;

/** Escape has closed a list. */
export function leaveList() {
  leave?.();
}

/**
 * What somebody has asked for, with the lists that it takes. They have the keyboard, and the page that has opened them gets
 * it back at the end, unless something else has taken the place of the last one, such as another list or a click into a
 * file. VS Code does not say what has closed a list, so a key binding of ours does if it was Escape in the list. Where no
 * key binding can, it counts as Escape.
 */
export class Errand {
  /** Whether a list has given way, and the user is busy with something else. */
  gaveWay = false;
  private hadList = false;

  /** `answered` gives the page the keyboard back. A command has no page. */
  constructor(private readonly answered?: () => void) {}

  /** Shows a list. A `token` is for closing it if there is nothing to pick from. */
  async pick<T>(show: () => Thenable<T | undefined>, token?: vscode.CancellationToken): Promise<T | undefined> {
    let isLeft = !hearsEscape();
    const left = new Promise<void>((resolve) => {
      leave = () => {
        isLeft = true;
        resolve();
      };
    });
    const own = leave;
    this.hadList = true;
    void vscode.commands.executeCommand("setContext", LIST_OPEN, true);
    try {
      const picked = await show();
      if (picked !== undefined || token?.isCancellationRequested) return picked;
      if (!isLeft) await Promise.race([left, wait(WORD_MS)]);
      this.gaveWay = !isLeft;
      return undefined;
    } finally {
      if (leave === own) {
        leave = undefined;
        void vscode.commands.executeCommand("setContext", LIST_OPEN, false);
      }
    }
  }

  /** Has the user tick some of these, or none. */
  async pickSeveral<T extends vscode.QuickPickItem>(items: readonly T[], options: vscode.QuickPickOptions): Promise<T[]> {
    return (await this.pick(() => vscode.window.showQuickPick(items, { ...options, canPickMany: true }))) ?? [];
  }

  /** No list follows. */
  end() {
    if (this.hadList && !this.gaveWay) this.answered?.();
  }
}

/** Before 1.105 VS Code kept Escape in a list to itself, and no key binding heard of it. */
function hearsEscape() {
  const [major, minor] = vscode.version.split(".").map(Number);
  return major > 1 || minor >= 105;
}
