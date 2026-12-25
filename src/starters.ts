// What can start a server of a project: the tasks of VS Code, and the services of its Compose files. A stranger may have
// written both. This only looks for them and runs nothing.
import * as path from "node:path";
import * as vscode from "vscode";
import { composeSets, isComposeFile, isServiceName, servicesInCompose } from "./composeFile";
import { findDocker } from "./dockerCli";
import { groupRows } from "./listeners";
import { readProject } from "./projectFiles";
import { COMPOSE, isCompound, isSameStarter, keyOf, starterName, type StarterKey } from "./starterKey";

const LOOKUP_MS = 5000;
/** A file with more is none that people have written. */
const MOST_SERVICES = 100;

export interface Starter {
  key: StarterKey;
  /** What VS Code is to run. */
  task: vscode.Task;
  /** The same as text, as far as it can be told. */
  command: string;
  /** How it goes with a port, such as "names port 3000". Nothing if it does not mention it. */
  claim(port: number): string | undefined;
}

/** Looks for them as often as one click needs, and asks VS Code and the disk only once. */
export class Search {
  /** By their type. Those of any type have none. */
  private readonly tasks = new Map<string | undefined, Promise<Starter[]>>();
  private readonly services = new Map<string, Promise<Services>>();
  /** Without it there are no services. */
  private readonly docker: Promise<string | undefined>;

  constructor(private readonly usesDocker: boolean) {
    this.docker = usesDocker ? findDocker() : Promise.resolve(undefined);
  }

  /** Why no service can start, if that is so. */
  async lack(): Promise<string | undefined> {
    if (await this.docker) return undefined;
    return this.usesDocker ? "The docker command was not found" : "harbour.docker is off";
  }

  /** All that can start something in these folders. A task of the whole window can do so in each. */
  async all(folders: readonly vscode.WorkspaceFolder[]): Promise<Starter[]> {
    const [tasks, ...services] = await Promise.all([this.tasksOf(), ...folders.map((folder) => this.servicesIn(folder))] as const);
    return [...tasks.filter(({ key }) => key.folder === undefined || folderOf(key, folders)), ...services.flatMap(({ found }) => found)];
  }

  /** Finds again what was picked before, or says why it cannot start. */
  async find(key: StarterKey, folders: readonly vscode.WorkspaceFolder[]): Promise<Starter | string> {
    const name = starterName(key);
    const isIt = (starter: Starter) => isSameStarter(starter.key, key);
    if ("service" in key) {
      const lack = await this.lack();
      if (lack) return `${lack}, so ${name} cannot start.`;
      const folder = folderOf(key, folders);
      const { found, isPartial } = folder ? await this.servicesIn(folder) : NONE;
      return found.find(isIt) ?? `${name} ${isPartial ? "was not found, but not every file could be read" : "is gone"}.`;
    }
    // Whatever offers tasks can take seconds to name them, so at first only the one is asked that had this one.
    const own = key.type ? (await this.tasksOf(key.type)).filter(isIt) : [];
    const [found, ...more] = own.length ? own : (await this.all(folders)).filter(isIt);
    return more.length ? `Several tasks are called ${name}.` : found ?? `${name} is gone.`;
  }

  private tasksOf(type?: string) {
    const found = this.tasks.get(type) ?? fetchTasks(type ? { type } : undefined);
    this.tasks.set(type, found);
    return found;
  }

  private servicesIn(folder: vscode.WorkspaceFolder) {
    const address = folder.uri.toString();
    const found = this.services.get(address) ?? this.docker.then((docker) => readServices(folder, docker));
    this.services.set(address, found);
    return found;
  }
}

function folderOf({ folder }: StarterKey, folders: readonly vscode.WorkspaceFolder[]) {
  return folders.find(({ uri }) => uri.toString() === folder);
}

async function fetchTasks(filter?: vscode.TaskFilter): Promise<Starter[]> {
  return (await vscode.tasks.fetchTasks(filter)).map((task) => {
    const command = commandOf(task);
    // Only the user may know what else is in the variables, so nobody gets to see them.
    const text = [task.name, task.detail, command, ...Object.values(variablesOf(task))].join("\n");
    return { key: keyOf(task), task, command, claim: (port) => isNamed(port, text) ? `names port ${port}` : undefined };
  });
}

function commandOf(task: vscode.Task) {
  const { execution } = task;
  if (!execution) return isCompound(task) ? "Starts other tasks" : "";
  if ("process" in execution) return [execution.process, ...execution.args].join(" ");
  if (!("commandLine" in execution)) return "";
  const { commandLine, command, args = [] } = execution;
  return commandLine ?? [command, ...args].map((word) => (typeof word === "object" ? word.value : word)).join(" ");
}

function variablesOf({ execution }: vscode.Task) {
  return (execution && "options" in execution && execution.options?.env) || {};
}

/** Whether a text has a port as a number of its own, and not as a part of "13000", "3000ms" or "1.3000". */
function isNamed(port: number, text: string) {
  return new RegExp(`(?<![\\d.])${port}(?!\\w|\\.\\d)`).test(text);
}

interface Services {
  found: Starter[];
  /** Whether something was left out, as where the disk is slow. */
  isPartial: boolean;
}

const NONE: Services = { found: [], isPartial: false };

/** The services of all Compose files that the search for ports to suggest would read, too. */
async function readServices(folder: vscode.WorkspaceFolder, docker?: string): Promise<Services> {
  // Only the disk of this computer is looked at.
  if (!docker || folder.uri.scheme !== "file") return NONE;
  const texts = new Map<string, string>();
  const isPartial = await readProject(
    folder.uri.fsPath, isComposeFile, performance.now() + LOOKUP_MS, (file, text) => { texts.set(file, text); }
  );
  const found = [...groupRows([...texts.keys()], path.posix.dirname)].flatMap(([place, files]) =>
    composeSets(files.map((file) => path.posix.basename(file))).flatMap((names) => {
      const set = names.map((name) => path.posix.join(place, name));
      const services = groupRows(set.flatMap((file) => servicesInCompose(texts.get(file) ?? "")), ({ name }) => name);
      return [...services].filter(([name]) => isServiceName(name)).slice(0, MOST_SERVICES)
        .flatMap(([name, parts]) => serviceStarter(folder, docker, set, name, parts.flatMap(({ ports }) => ports)) ?? []);
    }));
  return { found, isPartial };
}

/**
 * What starts one service. The program is docker and nothing else, no shell reads a word of it, and what comes from the
 * file is one name that can be no option.
 */
function serviceStarter(
  folder: vscode.WorkspaceFolder, docker: string, files: readonly string[], service: string, ports: readonly number[]
): Starter | undefined {
  const args = (paths: readonly string[]) => ["compose", ...paths.flatMap((file) => ["-f", file]), "up", "-d", service];
  const paths = files.map((file) => path.join(folder.uri.fsPath, file));
  // VS Code would put something else in its place, and could run a command for it.
  if (paths.some((file) => file.includes("${"))) return undefined;
  const key = { service, file: files[0], folder: folder.uri.toString() };
  // In the file, ${PWD} is the folder of the task, so that is the one that Compose goes by for all else. A bare name would
  // be looked for there, too, where the project could have a program of its own.
  const execution = new vscode.ProcessExecution(docker, args(paths), { cwd: path.dirname(paths[0]) });
  return {
    key, task: new vscode.Task({ type: COMPOSE, ...key }, folder, service, "compose", execution),
    command: ["docker", ...args(files)].join(" "),
    claim: (port) => ports.includes(port) ? `publishes port ${port}` : undefined
  };
}
