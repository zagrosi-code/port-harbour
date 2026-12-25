import * as vscode from "vscode";
import { endLabel, presenceLabel, type ExpectedPort, type ExpectedState, type StartState } from "./expected";
import type { Expectation } from "./expectedSetting";
import type { Harbour } from "./harbour";
import { Picks } from "./picks";
import type { Look } from "./recognition";
import { canShow, failureOf, isInDoubt, resultOf, showRun, terminalOf, type Run } from "./run";
import { isCompound, starterName, type StarterKey } from "./starterKey";
import type { Starter } from "./starters";
import { TaskRuns } from "./taskRuns";
import { plainText, portsLabel } from "./text";
import { uptime } from "./uptime";

/** After this it is said that nobody listens yet. A server that takes longer is no failure. */
const SILENT_MS = 60_000;
/** What ends well can have left its server behind, which may need a moment. */
const LEFT_MS = 5000;
/** The first look after an end may have begun before it, and one look can miss a server. */
const SETTLED = 2;
/** It can take this long to find out whose server has come. */
const UNCLEAR_MS = 5000;

/** An expected port, with who is there if anybody can tell. */
export type Place = Expectation & { now?: ExpectedState };

/** A port, and what the user has chosen to start its server. */
export interface Choice {
  place: Expectation;
  starter: Starter;
}

/** Somebody who has clicked and waits for an answer. */
interface Click {
  place: Expectation;
  key: StarterKey;
  /** Whether it was told that nobody listens yet. */
  isTold?: boolean;
  /** When a server has come. */
  came?: number;
}

/**
 * What starts the servers of the expected ports, and what becomes of that. The state belongs to the run of a task, so all
 * ports that one task is for wait for it together, whoever has begun it.
 */
export class Starts {
  readonly picks: Picks;
  private readonly runs: TaskRuns;
  private clicks: Click[] = [];
  /** Whether anybody still waited at the last answer. After that the scanner may rest. */
  private wasWaiting = false;
  /** For each port, when somebody was there last, and the run that has nothing more to say. */
  private readonly served = new Map<string, number>();
  private readonly over = new Map<string, Run>();
  /** How long the computer has slept, and until when. A server can do nothing in that time. */
  private readonly sleeps: { until: number; ms: number }[] = [];

  constructor(context: vscode.ExtensionContext, private readonly harbour: Harbour) {
    this.picks = new Picks(context);
    this.runs = new TaskRuns(context, () => harbour.follow());
  }

  /** Whether somebody waits for a first word or, after an end, for whether a server is there. */
  get isWaiting() {
    return this.clicks.some(({ isTold, key }) => {
      const run = this.runs.of(key);
      return run !== undefined && !isInDoubt(run) && (!isTold || run.rest !== undefined);
    });
  }

  /** What a page is told of a port beside who is there. */
  describe(place: Place): Pick<ExpectedPort, "starter" | "start" | "hasTerminal"> {
    const starter = this.picks.of(place);
    const run = starter && this.runs.of(starter);
    const start = run && place.now?.is === "missing" ? this.stateOf(run, place) : undefined;
    return {
      ...(starter && { starter: starterName(starter) }), ...(start && { start }), ...(run && canShow(run) && { hasTerminal: true })
    };
  }

  /** Whether what was picked for a port runs already, or has just ended with a server that may still come. */
  isUnderWay(place: Place) {
    const starter = this.picks.of(place);
    return starter !== undefined && (this.isRunning(starter) || this.describe(place).start?.is === "coming");
  }

  isRunning(key: StarterKey) {
    return this.runs.running(key) !== undefined;
  }

  /**
   * Starts what was chosen for some ports, each task once. Nothing pauses between the question whether it is needed and the
   * start, because two clicks, views or ports can want the same.
   */
  launch(chosen: readonly Choice[]) {
    const places = this.placesById();
    const isWanted = ({ place }: Choice) => places.get(idOf(place))?.now?.is === "missing";
    const late = chosen.filter((choice) => !isWanted(choice)).map(({ place }) => ({ place, found: places.get(idOf(place)) }));
    if (late.length) refuse(late, late.length === chosen.length);
    // VS Code leaves out of a task that only starts others whatever it has been told to start before.
    const wanted = chosen.filter(isWanted).sort((a, b) => Number(isCompound(a.starter.task)) - Number(isCompound(b.starter.task)));
    for (const { place, starter } of wanted) {
      const { key } = starter;
      const running = this.runs.running(key);
      this.clicks = [...this.clicks.filter((click) => idOf(click.place) !== idOf(place)), { place, key }];
      if (running) this.showRunning(running, place);
      else {
        this.runs.begin(starter, (err) => {
          vscode.window.showErrorMessage(`${starterName(key)} was not started: ${plainText(err.message, 500)}`);
        });
      }
    }
    this.harbour.tend();
  }

  /** Shows what the task of a port says or has said, if anybody expects that port. */
  showTerminal(place?: Expectation) {
    const starter = place && this.picks.of(place);
    const run = starter && this.runs.of(starter);
    if (run) void showRun(run);
  }

  /** Takes note of who is at the ports. Every look counts once, and `isFirst` tells that nobody has looked right before. */
  look({ ts, uptime: until, from }: Look, isFirst: boolean) {
    if (from !== undefined && !isFirst) this.sleeps.push({ until, ms: ts - from });
    this.runs.look();
    for (const place of this.harbour.expectations.places) {
      if (!place.now || place.now.is === "missing") continue;
      this.served.set(idOf(place), uptime());
      const starter = this.picks.of(place);
      const run = starter && this.runs.of(starter);
      // What is seen just after the end of a task is the server that has ended. That of a service only begins there.
      if (run && ("service" in run.key || run.looks > SETTLED)) this.over.set(idOf(place), run);
    }
  }

  /** Answers the clicks of which the outcome is known by now. */
  answer() {
    if (!this.clicks.length || !this.harbour.isLooking) return;
    const places = this.placesById();
    const ended = new Map<Run, number[]>();
    const silent = new Map<Run, number[]>();
    this.clicks = this.clicks.filter((click) => {
      const place = places.get(idOf(click.place));
      const run = this.runs.of(click.key);
      if (!place?.now || !run) return false;
      if (place.now.is !== "missing") return !hasArrived(click, place);
      delete click.came;
      if (isInDoubt(run)) return true;
      const state = this.stateOf(run, place)?.is;
      if (state === "ended") note(ended, run, place);
      if (state === "silent" && !click.isTold) {
        note(silent, run, place);
        click.isTold = true;
      }
      // A service that is silent has nothing to add, for its command has ended long before.
      return state === "coming" || (state === "silent" && !isLeft(run));
    });
    for (const [run, ports] of ended) void this.tellEnd(run, ports);
    // Whoever has a view before his eyes sees it there.
    for (const [run, ports] of this.harbour.isInSight ? [] : silent) void this.tellSilence(run, ports);
    const { wasWaiting, isWaiting } = this;
    this.wasWaiting = isWaiting;
    if (wasWaiting && !isWaiting) this.harbour.tend();
  }

  /** From now on nobody waits for an answer. What runs goes on. */
  forget() {
    this.clicks = [];
  }

  private placesById() {
    return new Map(this.harbour.expectations.places.map((place) => [idOf(place), place]));
  }

  private stateOf(run: Run, place: Expectation): StartState | undefined {
    const { began, rest, looks } = run;
    if (this.over.get(idOf(place)) === run || isInDoubt(run)) return undefined;
    const now = uptime();
    if (rest !== undefined && !isLeft(run) && looks >= SETTLED && (failureOf(run) || now - rest >= LEFT_MS)) {
      return { is: "ended", ...resultOf(run).end };
    }
    const since = Math.max(began, this.served.get(idOf(place)) ?? 0, (isLeft(run) && rest) || 0);
    const slept = this.sleeps.filter(({ until }) => until > since).reduce((sum, { ms }) => sum + ms, 0);
    return { is: now - since - slept < SILENT_MS ? "coming" : "silent" };
  }

  private showRunning(run: Run, { port }: Expectation) {
    const terminal = terminalOf(run);
    if (terminal) terminal.show(true);
    // One that was begun just now gets its terminal at any moment, and VS Code shows it.
    else if (run.from === "earlier") void tellRunning(run, port);
  }

  private async tellEnd(run: Run, ports: readonly number[]) {
    const { end, isStopped } = resultOf(run);
    // Whoever has stopped it need not be told.
    if (isStopped) return;
    const text = `${endLabel(end)}, and nothing listens at ${portsLabel(ports)}.`;
    if (await vscode.window.showWarningMessage(text, ...terminalButton(run))) await showRun(run);
  }

  private async tellSilence(run: Run, ports: readonly number[]) {
    const text = `${starterName(run.key)} was started, but nothing listens at ${portsLabel(ports)} yet.`;
    if (await vscode.window.showInformationMessage(text, ...terminalButton(run))) await showRun(run);
  }
}

/** The command of a service ends as soon as its container runs, and leaves the rest to that. */
function isLeft(run: Run) {
  return "service" in run.key && run.rest !== undefined && !failureOf(run);
}

function idOf({ port, folder }: Expectation) {
  return `${port} ${folder?.uri.toString() ?? ""}`;
}

function note(ports: Map<Run, number[]>, run: Run, { port }: Expectation) {
  ports.set(run, [...new Set([...ports.get(run) ?? [], port])].sort((a, b) => a - b));
}

function terminalButton(run: Run) {
  return canShow(run) ? ["Show Terminal"] : [];
}

/** Tells whose server has come, once that is clear. */
function hasArrived(click: Click, { port, now }: Place) {
  click.came ??= uptime();
  if (now?.is === "unclear" && uptime() - click.came < UNCLEAR_MS) return false;
  vscode.window.setStatusBarMessage(`Port ${port}: ${presenceLabel({ now })}`, 5000);
  return true;
}

/** Tells why nothing was started for some ports: somebody is there, nobody can tell, or a port is expected no more and not found. */
export function refuse(late: readonly { place: Expectation; found?: Place }[], isAll = true) {
  const why = late.map(({ place: { port }, found }) =>
    `Port ${port}${found ? `: ${presenceLabel({ now: found.now })}` : " is not expected here any more"}.`);
  vscode.window.showInformationMessage([isAll ? "Nothing was started." : "The others are on their way.", ...new Set(why)].join(" "));
}

async function tellRunning(run: Run, port: number) {
  const text = `${starterName(run.key)} runs already, and nothing listens at port ${port} yet.`;
  if (await vscode.window.showInformationMessage(text, "Show Running Tasks")) await showRun(run);
}
