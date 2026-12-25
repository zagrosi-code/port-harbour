// The tasks and terminals of the window in the stand-in for VS Code. A test says which tasks there are and what becomes of
// each.

export const TaskScope = { Global: 1, Workspace: 2 };

export class Task {
  isBackground = false;
  constructor(definition, scope, name, source, execution, problemMatchers = []) {
    Object.assign(this, { definition, scope, name, source, execution, problemMatchers });
  }
}

export class ProcessExecution {
  constructor(process, args, options) {
    Object.assign(this, { process, args, options });
  }
}

/** A line for a shell, or a command with its arguments. What it does not have is there and undefined. */
export class ShellExecution {
  constructor(command, args, options) {
    const [commandLine, words] = Array.isArray(args) ? [undefined, { command, args, options }] : [command, { command: undefined, args: undefined, options: args }];
    Object.assign(this, { commandLine, ...words });
  }
}

/** Calls off what was begun with its token. */
class CancellationTokenSource {
  token = { isCancellationRequested: false };
  cancel() { this.token.isCancellationRequested = true; }
}

/**
 * `tasks` are those that VS Code finds, or a function that answers its filter. `terminals` are the process IDs of those
 * that are open from the start, as after a restart of the extensions, and `running` gives those of the tasks that run
 * already. `execute` is what happens when the extension starts a task.
 */
export function makeTasks({ tasks = [], terminals = [], running: active = () => [], execute = () => {} } = {}) {
  const heard = new Map();
  const on = (name) => (callback) => { heard.set(name, [...(heard.get(name) ?? []), callback]); return { dispose() {} }; };
  const tell = (name, event) => { for (const callback of heard.get(name) ?? []) callback(event); };
  const running = active(tasks).map((task) => ({ task }));
  /** Those whose process VS Code has told of. */
  const begun = new Set(running);
  const open = [];
  const desk = {
    tasks, open, running,
    /** The filter of each time that VS Code was asked for tasks. */
    asked: [],
    /** The runs of all tasks that the extension has started. */
    started: [],
    /** The names of these tasks. */
    startedNames: () => desk.started.map(({ task }) => task.name),
    openTerminal(pid) {
      const terminal = {
        processId: Promise.resolve(pid), exitStatus: undefined, shown: [], show(preserveFocus = false) { this.shown.push(preserveFocus); }
      };
      open.push(terminal);
      tell("openTerminal", terminal);
      return terminal;
    },
    closeTerminal(terminal, code) {
      terminal.exitStatus = { code };
      open.splice(open.indexOf(terminal), 1);
      tell("closeTerminal", terminal);
    },
    /** Somebody else starts a task in VS Code. */
    run(task, pid, terminal) {
      const execution = { task };
      running.push(execution);
      return { execution, terminal: desk.begin(execution, pid, terminal) };
    },
    /** The process of a task begins in a terminal, which can be one that has served before. A task without one has no process. */
    begin(execution, pid, terminal = pid && desk.openTerminal(pid)) {
      if (terminal) terminal.processId = Promise.resolve(pid);
      begun.add(execution);
      tell("startTask", { execution });
      if (pid) tell("startProcess", { execution, processId: pid });
      return terminal;
    },
    /** The program of a task cannot be launched. Its terminal says why, and never gets to know a process. */
    fail(execution) {
      desk.openTerminal(new Promise(() => {}));
      begun.add(execution);
      tell("startTask", { execution });
      tell("startProcess", { execution, processId: undefined });
      desk.end(execution, undefined);
    },
    /** The process of a task ends, and the task with it. */
    end(execution, exitCode) {
      if (!begun.has(execution)) throw new Error(`${execution.task.name} has not begun`);
      tell("endProcess", { execution, exitCode });
      desk.drop(execution);
    },
    /** A task ends of which no process is known. */
    drop(execution) {
      const at = running.indexOf(execution);
      if (at >= 0) running.splice(at, 1);
      tell("endTask", { execution });
    }
  };
  for (const pid of terminals) desk.openTerminal(pid);
  return {
    desk,
    api: {
      Task, ProcessExecution, ShellExecution, TaskScope, CancellationTokenSource, QuickPickItemKind: { Separator: -1, Default: 0 },
      tasks: {
        async fetchTasks(filter) {
          desk.asked.push(filter);
          const found = typeof desk.tasks === "function" ? await desk.tasks(filter) : desk.tasks;
          return found.filter(({ definition }) => !filter?.type || definition.type === filter.type);
        },
        /** It is known to run before anything of it has begun. Until VS Code tells its end, every start of it is the same. */
        async executeTask(task) {
          await execute(task);
          const known = running.find((each) => each.task === task);
          const execution = known ?? { task };
          if (!known) running.push(execution);
          desk.started.push(execution);
          return execution;
        },
        get taskExecutions() { return [...running]; },
        onDidStartTask: on("startTask"), onDidStartTaskProcess: on("startProcess"),
        onDidEndTaskProcess: on("endProcess"), onDidEndTask: on("endTask")
      }
    },
    /** What belongs to the window. */
    window: {
      get terminals() { return [...open]; },
      onDidOpenTerminal: on("openTerminal"), onDidCloseTerminal: on("closeTerminal")
    }
  };
}
