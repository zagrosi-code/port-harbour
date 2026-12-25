// What a Compose file says of its services. A stranger may have written it, so this only reads its text: it runs nothing,
// looks up no variable, and takes no longer than the text is long.
import { once, publishedPorts, readPorts, withDefaults, type WrittenPort } from "./writtenPorts";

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
