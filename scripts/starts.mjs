// A project that misses some of its ports, and the tasks that could start their servers.
import fs from "node:fs";
import path from "node:path";
import { flush } from "./extension-host.mjs";
import { folder, openShop } from "./expected.mjs";
import { ShellExecution, Task, TaskScope } from "./task-host.mjs";

/** A docker that nobody runs. A service is offered only if there is one on the PATH. */
export const PROGRAM = path.join(folder("programs"), "docker");
fs.writeFileSync(PROGRAM, "", { mode: 0o755 });

let projects = 0;

/** Makes a folder with these files, whose texts are given by their paths. */
export function project(files = {}, name = `project-${++projects}`) {
  const root = folder(name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const scopeOf = (root) => (root ? { uri: { fsPath: root, toString: () => `file://${root}` }, name: path.basename(root), index: 0 } : TaskScope.Workspace);

/** A script of a package.json, as VS Code offers it. */
export const script = (root, name, command, extra) => Object.assign(
  new Task({ type: "npm", script: name }, scopeOf(root), name, "npm", new ShellExecution("npm", ["run", name])), { detail: command, ...extra });

/** A task that somebody has written down in tasks.json, for a folder or without one for the whole window. */
export const written = (root, name, command, extra) => Object.assign(
  new Task({ type: "shell", id: `${name}-of-this-session` }, scopeOf(root), name, "Workspace", new ShellExecution(command)), extra);

/** One of these that only starts others. */
export const compound = (root, name) => new Task({ type: "$composite" }, scopeOf(root), name, "Workspace");

/** Picks what has this label. */
export const choose = (label) => (items) => items.find((item) => item.label === label);

/** What the user was told in messages. */
export const said = ({ notices }) => notices.filter(([kind]) => kind !== "status").map(([, text]) => text);

/** Lets a click, the search of a folder and the start of a task come to their end. The disk may take its time. */
export async function settle() {
  for (let quiet = 0; quiet < 10; quiet++) {
    await flush();
    if (process.getActiveResourcesInfo().some((name) => /^(FS|Close)Req/.test(name))) quiet = 0;
  }
}

/**
 * Opens a project that expects `ports`, of which nobody has any yet. `root` is its folder if there is one already, and
 * `tasks` makes the tasks of a folder.
 */
export async function openProject(t, {
  ports = { 3000: "Web app" }, files, root = project(files), tasks = () => [], folderSettings, env = { PATH: path.dirname(PROGRAM) }, ...options
} = {}) {
  const host = openShop(t, {}, {
    folders: [root], folderSettings: { [root]: { expectedPorts: ports }, ...folderSettings }, tasks: tasks(root), env, ...options
  });
  Object.assign(host, {
    root,
    /** What the page is told of one port. */
    at: (port, name) => host.expected().find((entry) => entry.port === port && entry.folder === name),
    /** The scanner looks every two seconds while this much time goes by, and finds these rows. */
    async look(seconds = 1, ...rows) {
      for (let left = seconds; left > 0; left -= 2) {
        host.uptime += Math.min(left, 2);
        host.now += Math.min(left, 2) * 1000;
        host.publish(...rows);
        await settle();
      }
    },
    /** What each list has offered that was shown so far. */
    lists: () => host.picks.map(({ items }) => items.filter(({ kind }) => kind !== -1).map(({ label }) => label)),
    /** A click on the start of a port, whose button has this name on it. */
    async start(port = 3000, starter = host.at(port)?.starter) {
      await host.send({ type: "start", port, starter });
      await settle();
    }
  });
  if (options.isShown !== false) await host.look();
  return host;
}
