// What a Compose file says of its services. A stranger may have written it, so this only reads its text: it runs nothing,
// looks up no variable, and takes no longer than the text is long.
import { once, publishedPorts, readPorts, withDefaults, type WrittenPort } from "./writtenPorts";

/** A service, and the ports of this computer that it publishes. */
export interface Service {
  name: string;
  ports: number[];
}

/** One entry of `ports`: a mapping in one line, or a list of fields. */
interface Entry {
  mapping?: string;
  published?: string;
  protocol?: string;
}

/**
 * Reads the services and what they publish, in the ways that most people write it. This is no reader for all of YAML:
 * whatever is written in another way is left out.
 */
export function servicesInCompose(text: string): Service[] {
  const services: { name: string; entries: Entry[] }[] = [];
  let entry: Entry | undefined;
  /** The keys that a line lies in, from the outermost. */
  const keys: { indent: number; name: string }[] = [];
  for (const line of withDefaults(text.replace(/^\uFEFF/, "")).split("\n")) {
    const { indent, dash, written } = readLine(line);
    if (!written && !dash) continue;
    // A list may begin right below its key.
    while (keys.length && keys[keys.length - 1].indent >= (dash ? indent + 1 : indent)) keys.pop();
    const { name, value } = readField(written);
    const isInside = keys[0]?.name === "services";
    const service = services[services.length - 1];
    if (isInside && keys.length === 3 && keys[2].name === "ports") {
      if (dash) {
        entry = {};
        service.entries.push(entry);
      }
      if (entry && (name === "published" || name === "protocol")) entry[name] = value;
      else if (entry && dash && name === undefined) entry.mapping = value;
    } else if (!dash && name !== undefined) {
      if (isInside && keys.length === 1) services.push({ name, entries: [] });
      if (isInside && keys.length === 2 && name === "ports" && /^\[.*\]$/.test(value)) {
        for (const mapping of value.slice(1, -1).split(",")) service.entries.push({ mapping: unquoted(mapping) });
      }
      entry = undefined;
      // What has a value on its own line holds no list below.
      keys.push({ indent, name: value ? "" : name });
    }
  }
  return services.map(({ name, entries }) => ({ name, ports: entries.flatMap(portsOf) }));
}

function portsOf({ mapping, published = "", protocol = "tcp" }: Entry) {
  return [...(mapping !== undefined ? publishedPorts(mapping) : protocol === "tcp" ? readPorts(published) : [])];
}

export function portsInCompose(text: string): WrittenPort[] {
  return once(servicesInCompose(text).flatMap(({ name, ports }) => ports.map((port) => ({ port, label: name }))));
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

/** Whether Compose allows this name, and nobody can take it for an option. */
export function isServiceName(name: string) {
  return /^[\w.][\w.-]*$/.test(name);
}

/** What Compose looks for where it is told no file, in its own order. It takes the first of each. */
const USUAL = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"];
const OVERRIDES = ["compose.override.yml", "compose.override.yaml", "docker-compose.override.yml", "docker-compose.override.yaml"];

/** Puts the usual file of a folder together with what overrides it. Every other one stands for itself. */
export function composeSets(names: readonly string[]): string[][] {
  const override = OVERRIDES.find((name) => names.includes(name));
  const usual = override && USUAL.find((name) => names.includes(name));
  if (!usual) return names.map((name) => [name]);
  return names.filter((name) => name !== override).map((name) => (name === usual ? [usual, override] : [name]));
}
