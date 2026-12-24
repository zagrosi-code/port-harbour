import * as vscode from "vscode";
import type { Harbour } from "./harbour";
import { leftoverHours } from "./leftovers";
import { groupRows, type Snapshot, type SocketRow } from "./listeners";
import { scanning } from "./palette";
import { ageLabel, projectName } from "./rows";
import { leftoverRule } from "./servers";
import { PATIENCE_SECONDS, type Outcome, type Result } from "./stop";
import { plainText } from "./text";

/** How many lists were opened. Each closes the one before, which must then leave the keyboard to it. */
let lists = 0;

/** Lists the servers that were forgotten from earlier work, and stops those that the user picks and confirms. */
export async function tidyUp(harbour: Harbour, answered?: () => void) {
  const { leftovers, scanner, stopper } = harbour;
  const found = await scanning(async () => {
    const snapshot = await scanner.current();
    await leftovers.lookUp();
    leftovers.judge(snapshot);
    return snapshot;
  });
  if (!found) return;
  const servers = serversOf(found);
  if (!servers.length) {
    vscode.window.showInformationMessage(leftovers.canTell
      ? `No leftover servers. ${leftoverRule(`more than ${leftoverHours()} h ago`)}` : cannotTell());
    return;
  }
  const watched = ageLabel(scanner.since, found.ts);
  const nth = ++lists;
  const picked = await vscode.window.showQuickPick(servers, {
    title: "Tidy up leftover servers",
    placeHolder: "Choose which to stop. "
      + (watched ? `No client seen since Port Harbour began to watch, ${watched} ago.` : "None has a client right now."),
    canPickMany: true, ignoreFocusOut: true, matchOnDescription: true, matchOnDetail: true
  });
  if (!picked?.length) {
    if (nth === lists) answered?.();
    return;
  }
  const [title, them] = picked.length === 1 ? ["Stop 1 leftover server?", "it"] : [`Stop ${picked.length} leftover servers?`, "them"];
  const detail = [...picked.map(({ line }) => line), "", `Make sure that no other window still needs ${them}.`].join("\n");
  tell(await stopper.stopLeftovers(picked.map(({ rows }) => rows), title, { detail, answered }));
}

function cannotTell() {
  return vscode.workspace.workspaceFolders?.length
    ? "Port Harbour cannot look up every project folder, and so it calls no server left over. One may be on a drive that "
      + "does not answer, or not on this computer."
    : "Open a folder first. Without one, Port Harbour cannot tell which projects you work on in this window, and calls no "
      + "server left over.";
}

/** One entry for each process, because a signal ends all that it listens on. */
function serversOf({ ts, conns }: Snapshot) {
  const processes = groupRows(conns.filter(({ leftover }) => leftover), ({ pid }) => String(pid));
  return [...processes.values()].map((rows) => {
    const [{ framework, project_root, started_at }] = rows;
    const { name, ports } = nameOf(rows);
    const port = `port${ports.length > 1 ? "s" : ""} ${ports.join(", ")}`;
    const started = `started ${ageLabel(started_at, ts)} ago`;
    return {
      rows, label: name, description: [port, framework, started].join(" · "), detail: plainText(project_root),
      line: [name, port, started].join(" · ")
    };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

/** The name comes from a file of the project, and VS Code would run what it can hide in one. */
function nameOf(rows: SocketRow[]) {
  return { name: plainText(projectName(rows[0])), ports: [...new Set(rows.map(({ port }) => port))].sort((a, b) => a - b) };
}

/** In the order they are told, because a long message may be cut off. */
const SAID: Record<Outcome, string> = {
  failed: "Failed",
  running: `Still running ${PATIENCE_SECONDS} seconds after SIGTERM`,
  closed: "Closed its port, but has not ended yet",
  replaced: "Ended, but its port is in use again",
  changed: "Left alone, may have changed since you chose",
  needed: "Left alone, may be in use again",
  gone: "Had already ended",
  stopped: "Stopped"
};

function tell(results: Result[]) {
  if (!results.length) return;
  const said = Object.entries(SAID).flatMap(([outcome, words]) => {
    const names = results.filter((result) => result.outcome === outcome).map(({ rows, reason }) => {
      const { name, ports } = nameOf(rows);
      return `${name} (${ports.join(", ")})${reason ? `, ${plainText(reason)}` : ""}`;
    });
    return names.length ? `${words}: ${names.join(", ")}.` : [];
  }).join(" ");
  if (results.every(({ outcome }) => outcome === "stopped" || outcome === "gone")) vscode.window.showInformationMessage(said);
  // VS Code shows more than one line of a message only if it has a button.
  else vscode.window.showWarningMessage(said, "OK");
}
