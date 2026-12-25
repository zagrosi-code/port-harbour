import * as vscode from "vscode";
import { Errand } from "./errand";
import { presenceLabel } from "./expected";
import { folderName, foldersOrHint, type Expectation } from "./expectedSetting";
import type { Fields } from "./fields";
import type { Harbour } from "./harbour";
import { isSameStarter, starterName, type StarterKey } from "./starterKey";
import { Search, type Starter } from "./starters";
import { refuse, type Choice, type Place } from "./starts";
import { suggestPorts } from "./suggestions";
import { plainText } from "./text";
import { isUsual } from "./writtenPorts";

/** What is chosen starts right away or, of several, after the last list. */
const CHOOSE = "Choose what starts it, this time and from now on.";

/**
 * Starts the server of a port that a page points at. `starter` is what its button named. If that is not what the user has
 * picked for this port, or cannot be found again, a list opens.
 */
export async function startPort(harbour: Harbour, message: Fields, answered: () => void) {
  const place = harbour.expectations.find(message);
  const key = place && harbour.starts.picks.of(place);
  await startAt(harbour, place, key && starterName(key) === message.starter ? key : undefined, answered);
}

/** Has the user pick anew what starts the server of a port, and starts that. */
export async function choosePort(harbour: Harbour, message: Fields, answered: () => void) {
  await startAt(harbour, harbour.expectations.find(message), undefined, answered);
}

async function startAt(harbour: Harbour, place: Place | undefined, key: StarterKey | undefined, answered: () => void) {
  if (!place) return;
  if (place.now?.is !== "missing") {
    refuse([{ place, found: place }]);
    return;
  }
  await startChosen(harbour, answered, async (errand) => {
    const starter = await findStarter(harbour, errand, new Search(harbour.quay.enabled), place, key);
    return starter ? [{ place, starter }] : [];
  });
}

/** Lists what is missing, and starts all that the user ticks. */
export async function startExpected(harbour: Harbour, answered?: () => void) {
  if (harbour.isClosed) {
    const answer = await vscode.window.showInformationMessage("The harbour is closed, so nobody looks at the ports.", "Open Harbour");
    if (answer) await harbour.openSidebar();
    return;
  }
  if (!foldersOrHint().length) return;
  if (!harbour.expectations.places.length) {
    const answer = await vscode.window.showInformationMessage("No port is expected here yet.", "Suggest Expected Ports");
    if (answer) await suggestPorts(harbour, answered);
    return;
  }
  await startChosen(harbour, answered, async (errand) => {
    const places = await pickPlaces(harbour, errand);
    const search = new Search(harbour.quay.enabled);
    const chosen: Choice[] = [];
    for (const place of places) {
      const starter = await findStarter(harbour, errand, search, place, harbour.starts.picks.of(place));
      if (starter) chosen.push({ place, starter });
    }
    return chosen;
  });
}

/** Has the user choose on an errand, and starts what comes of it. */
async function startChosen(harbour: Harbour, answered: (() => void) | undefined, choose: (errand: Errand) => Promise<Choice[]>) {
  const errand = new Errand(answered);
  await harbour.looking(async () => {
    try {
      harbour.starts.launch(await choose(errand).finally(() => errand.end()));
    } catch (err) {
      // VS Code can fail to find tasks, as when an extension that offers some does.
      vscode.window.showErrorMessage(`Nothing was started: ${plainText((err as Error).message, 500)}`);
    }
  });
}

async function pickPlaces({ expectations, starts }: Harbour, errand: Errand): Promise<Place[]> {
  const missing = expectations.places.filter(({ now }) => now?.is === "missing");
  const started = missing.filter((place) => starts.isUnderWay(place));
  const places = missing.filter((place) => !started.includes(place));
  if (!places.length) {
    vscode.window.showInformationMessage(missing.length
      ? "Everything that is missing has been started already." : "Nothing is missing. Somebody listens at every port that is expected here.");
    return [];
  }
  /** Two folders can expect one port, but only one of them can have it. */
  const ticked = new Set(started.map(({ port }) => port));
  const picked = await errand.pickSeveral(places.map((place) => {
    const { port, label, folder } = place;
    const { starter } = starts.describe(place);
    const isTicked = starter !== undefined && !ticked.has(port);
    if (isTicked) ticked.add(port);
    return {
      label: String(port), description: [label, folder && folderName(folder)].filter(Boolean).join(" · "),
      detail: starter ?? "You pick what starts it", picked: isTicked, place
    };
  }), {
    title: "Start expected servers", placeHolder: "Choose the ports whose servers are to start now.",
    matchOnDescription: true, matchOnDetail: true
  });
  return picked.map(({ place }) => place);
}

/** What was picked for a port before, if it is found again, and otherwise what the user picks now. */
async function findStarter({ starts }: Harbour, errand: Errand, search: Search, place: Place, key?: StarterKey) {
  const folders = place.folder ? [place.folder] : vscode.workspace.workspaceFolders ?? [];
  const found = key && await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: `Looking for ${starterName(key)}` }, () => search.find(key, folders)
  );
  if (typeof found === "object") return found;
  // Another list would close what the user is busy with.
  if (errand.gaveWay) return undefined;
  const before = starts.picks.of(place);
  const picked = await pickStarter(errand, search, folders, place, {
    why: found, isBefore: ({ key }) => before !== undefined && isSameStarter(key, before), isRunning: ({ key }) => starts.isRunning(key)
  });
  if (!picked) return undefined;
  starts.picks.remember(place, picked.key);
  return picked;
}

interface Hints {
  /** Why what was picked before does not count. */
  why?: string;
  isBefore(starter: Starter): boolean;
  isRunning(starter: Starter): boolean;
}

/** Lists what can start a server, with what mentions its port first. The list is there at once and fills when all is found. */
async function pickStarter(
  errand: Errand, search: Search, folders: readonly vscode.WorkspaceFolder[], place: Expectation, hints: Hints
) {
  const { port, label, folder } = place;
  const empty = new vscode.CancellationTokenSource();
  const items = search.all(folders).then((starters) => {
    if (!starters.length) empty.cancel();
    return listOf(starters, place, hints);
  });
  const name = folder && folderName(folder);
  const why = hints.why ? `${hints.why} ` : "";
  const picked = await errand.pick(() => vscode.window.showQuickPick(items, {
    title: `Start port ${port}${name ? ` of ${name}` : ""}${label ? `: ${label}` : ""}`, placeHolder: why + CHOOSE,
    matchOnDescription: true, matchOnDetail: true
  }, empty.token), empty.token);
  if (empty.token.isCancellationRequested) {
    const lack = await search.lack();
    const services = lack ? `. ${lack}, so Compose files were not read` : " and no service in a Compose file";
    const isSaid = lack !== undefined && why.startsWith(lack);
    void hintAtTasks(`${why}Nothing was found that could start port ${port}: no task of VS Code${isSaid ? "" : services}.`);
  }
  return picked?.starter;
}

type Item = vscode.QuickPickItem & { starter?: Starter };

function listOf(starters: readonly Starter[], { port, folder }: Expectation, { isBefore, isRunning }: Hints): Item[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const items = starters.map((starter) => {
    const { key, task, command } = starter;
    // Whose it is goes without saying where only one folder is asked.
    const owner = folder ? undefined : folders.find(({ uri }) => uri.toString() === key.folder);
    const claim = starter.claim(port);
    return {
      starter, claim, isUsual: isUsual(task.name.split(" ", 1)[0].toLowerCase()), label: starterName(key),
      description: [owner && folderName(owner), claim, isRunning(starter) && "runs already", isBefore(starter) && "picked before"].filter(Boolean).join(" · "),
      detail: plainText([command, task.detail].filter(Boolean).join(" · "))
    };
  });
  const [named, others] = [items.filter(({ claim }) => claim), items.filter(({ claim }) => !claim)];
  others.sort((a, b) => Number(b.isUsual) - Number(a.isUsual));
  const separator = { label: "others", kind: vscode.QuickPickItemKind.Separator };
  return [...named, ...(named.length && others.length ? [separator] : []), ...others];
}

async function hintAtTasks(text: string) {
  if (await vscode.window.showInformationMessage(text, "Configure Tasks")) {
    await vscode.commands.executeCommand("workbench.action.tasks.configureTaskRunner");
  }
}
