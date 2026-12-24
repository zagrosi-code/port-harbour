// The ports that a package.json or a Compose file names. A stranger may have written it, so this only reads its text: it
// runs nothing, looks up no variable, and takes no longer than the text is long.
import { readPort } from "./expected";

/** A port, and what the project seems to call its server. */
export interface WrittenPort {
  port: number;
  label: string;
}

/** The port of such a script is the port of the whole package. */
const USUAL_SCRIPTS = ["dev", "start", "serve", "develop"];

/** `folder` is the name of a package that has none. */
export function portsInPackage(text: string, folder: string): WrittenPort[] {
  const { name, scripts } = fields(parse(text));
  const title = (typeof name === "string" && name.replace(/^@[^/]*\//, "")) || folder;
  const ports: WrittenPort[] = [];
  for (const [script, command] of Object.entries(fields(scripts)).sort(([a], [b]) => Number(isUsual(b)) - Number(isUsual(a)))) {
    if (typeof command !== "string") continue;
    const label = isUsual(script) ? title : `${title} ${script}`;
    for (const port of portsInScript(withDefaults(command))) ports.push({ port, label });
  }
  return once(ports);
}

function isUsual(script: string) {
  return USUAL_SCRIPTS.includes(script);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

function fields(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Every port once, as it was named first. */
function once(ports: readonly WrittenPort[]) {
  const seen = new Set<number>();
  return ports.filter(({ port }) => !seen.has(port) && seen.add(port));
}

/** Puts in the default of every variable that has one, as in "${PORT:-3000}". Nobody knows the others. */
function withDefaults(text: string) {
  // A default can hang on another variable, and the inner one goes first.
  for (let depth = 0; depth < 5; depth++) text = text.replace(/\$\{\w+:?-([^${}\n]*)\}/g, "$1");
  return text;
}

/** Text in quotes, a space, the end of a command, a part of a word or a quote without its other half. */
const PIECES = /'([^']*)'|"([^"]*)"|(\s+)|([;&|()]+)|[^\s'";&|()]+|./g;

function* portsInScript(script: string, depth = 0): Generator<number> {
  let words = [""];
  for (const [piece, single, double, space, end] of script.replace(/\\(?=["'])/g, "").matchAll(PIECES)) {
    const quoted = single ?? double;
    if (end) {
      yield* portsInCommand(words);
      words = [""];
    } else if (space) {
      words.push("");
    } else if (quoted !== undefined && /\s/.test(quoted)) {
      // Such as what `concurrently` or `sh -c` is to run.
      if (depth < 4) yield* portsInScript(quoted, depth + 1);
    } else {
      words[words.length - 1] += quoted ?? piece;
    }
  }
  yield* portsInCommand(words);
}

/** They talk to a server that somebody else runs, or have another meaning for `-p`. */
const NO_SERVERS = new Set([
  "ssh", "scp", "sftp", "autossh", "rsync", "psql", "pg_dump", "pg_restore", "mysql", "mysqldump", "mariadb", "redis-cli",
  "mongosh", "mongodump", "mkdir", "cp", "tsc"
]);
const ENGINES = new Set(["docker", "podman", "nerdctl"]);

const ADDRESS = /^(?:[^=]*=)?(?:[a-z][a-z\d+.-]*:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)(?:[/?#].*)?$/i;
const VARIABLE = /^(?:\$env:)?((?:\w*_)?PORT)=(.*)$/;
const OPTION = /^(--?[a-z][\w.-]*?)(?:=(.*))?$/i;
const PORT_OPTION = /^-(?:.*[-_.])?port$|[a-z\d]Port$/;
/** A debugger listens there, and only while somebody looks for a fault. */
const DEBUGGER = /debug|inspect/i;

function* portsInCommand(words: readonly string[]): Generator<number> {
  const isEngine = words.some((word) => ENGINES.has(word));
  if (!isEngine && words.some((word) => NO_SERVERS.has(word))) return;
  const serves = words.includes("serve");
  for (const [i, word] of words.entries()) {
    const before = words[i - 1] ?? "";
    const [, address] = ADDRESS.exec(word) ?? [];
    const [, variable, assigned] = VARIABLE.exec(word) ?? [];
    if (address) {
      if (!DEBUGGER.test(word.split("=", 1)[0]) && !DEBUGGER.test(before)) yield* readPorts(address);
    } else if (variable) {
      if (!DEBUGGER.test(variable)) yield* readPorts(assigned);
    } else if (before === "runserver" || before === "http.server") {
      yield* readPorts(word);
    } else {
      yield* portsInOption(word.replace(/^-p(?=\d)/, "-p="), words[i + 1] ?? "", isEngine, serves);
    }
  }
}

function* portsInOption(word: string, next: string, isEngine: boolean, serves: boolean): Generator<number> {
  const [, name, value = next] = OPTION.exec(word) ?? [];
  if (!name || DEBUGGER.test(name)) return;
  if (name === "-p" || name === "--publish") {
    yield* publishedPorts(value);
    // Without a container it is the port itself, or a number of something else.
    if (!isEngine && Number(value) >= 1024) yield* readPorts(value);
  } else if (name === "--listen" || (name === "-l" && serves) || PORT_OPTION.test(name)) {
    yield* readPorts(value);
  }
  // Such as `-addr :8080`.
  if (value.startsWith(":")) yield* readPorts(value.slice(1));
}

function* readPorts(text: string): Generator<number> {
  const port = readPort(text);
  if (port !== undefined) yield port;
}

/** The ports of this computer in "8080:80", "127.0.0.1:8080:80/tcp" or "9000-9002:9000-9002". */
function* publishedPorts(mapping: string): Generator<number> {
  const match = /^(?:(?:(?:\d+\.){3}\d+|\[[\da-f:.]+\]):)?(\d+)(?:-(\d+))?:(\d+)(?:-(\d+))?(?:\/tcp)?$/i.exec(mapping);
  if (!match) return;
  const [, first, last = first, inner, innerLast = inner] = match;
  const count = Number(last) - Number(first) + 1;
  // Of several for one port inside, Docker takes any.
  if (count > 10 || count !== Number(innerLast) - Number(inner) + 1) return;
  for (let nth = 0; nth < count; nth++) yield* readPorts(count > 1 ? String(Number(first) + nth) : first);
}

/** One entry of `ports`: a mapping in one line, or a list of fields. */
interface Entry {
  service: string;
  mapping?: string;
  published?: string;
  protocol?: string;
}

/**
 * Reads what a service publishes, in the ways that most people write it. This is no reader for all of YAML: whatever is
 * written in another way is left out.
 */
export function portsInCompose(text: string): WrittenPort[] {
  const entries: Entry[] = [];
  let entry: Entry | undefined;
  /** The keys that a line lies in, from the outermost. */
  const keys: { indent: number; name: string }[] = [];
  for (const line of withDefaults(text.replace(/^\uFEFF/, "")).split("\n")) {
    const { indent, dash, written } = readLine(line);
    if (!written && !dash) continue;
    // A list may begin right below its key.
    while (keys.length && keys[keys.length - 1].indent >= (dash ? indent + 1 : indent)) keys.pop();
    const [services, service, ports] = keys;
    const { name, value } = readField(written);
    if (keys.length === 3 && services.name === "services" && ports.name === "ports") {
      if (dash) {
        entry = { service: service.name };
        entries.push(entry);
      }
      if (entry && (name === "published" || name === "protocol")) entry[name] = value;
      else if (entry && dash && name === undefined) entry.mapping = value;
    } else if (!dash && name !== undefined) {
      if (keys.length === 2 && services.name === "services" && name === "ports" && /^\[.*\]$/.test(value)) {
        for (const mapping of value.slice(1, -1).split(",")) entries.push({ service: service.name, mapping: unquoted(mapping) });
      }
      entry = undefined;
      // What has a value on its own line holds no list below.
      keys.push({ indent, name: value ? "" : name });
    }
  }
  return once(entries.flatMap(({ service, mapping, published = "", protocol = "tcp" }) => {
    const ports = mapping !== undefined ? publishedPorts(mapping) : protocol === "tcp" ? readPorts(published) : [];
    return [...ports].map((port) => ({ port, label: service }));
  }));
}

/** A line without its comment, and whether it begins an entry of a list. */
function readLine(line: string) {
  const comment = line.search(/(?:^|\s)#/);
  const content = (comment < 0 ? line : line.slice(0, comment)).trimEnd();
  const written = content.trimStart();
  const [dash] = /^-(?:\s+|$)/.exec(written) ?? [];
  return { indent: content.length - written.length, dash, written: written.slice(dash?.length ?? 0) };
}

/** Such as "published: 8080", or a value alone. An anchor before the value says nothing about it. */
function readField(written: string): { name?: string; value: string } {
  const colon = written.search(/:(?:\s|$)/);
  const value = unquoted(written.slice(colon + 1).trim().replace(/^&\S+\s*/, ""));
  return colon < 0 ? { value } : { name: unquoted(written.slice(0, colon)), value };
}

function unquoted(text: string) {
  const value = text.trim();
  return /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
}

/** Such as compose.yaml, docker-compose.yml or compose.dev.yaml. */
export function isComposeFile(name: string) {
  return /^(docker-)?compose([.-][\w.-]*)?\.ya?ml$/.test(name);
}
