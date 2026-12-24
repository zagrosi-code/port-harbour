// Turns what the `docker` command prints into data. Docker prints one JSON object per line.
import type { DockerContainer, DockerEvent, DockerImage, DockerPortMap } from "./docker";

export function parseContainers(text: string): DockerContainer[] {
  return readLines(text, (raw) => ({
    id: shortId(raw.ID ?? ""),
    image: raw.Image ?? "",
    name: raw.Names ?? raw.Name ?? "",
    state: (raw.State ?? raw.Status ?? "").toLowerCase().split(" ")[0],
    status: raw.Status ?? "",
    ports: parsePorts(raw.Ports ?? ""),
    created: raw.CreatedAt ?? raw.Created ?? "",
    ...parseSizeField(raw.Size ?? "")
  }));
}

export function parseImages(text: string): DockerImage[] {
  return readLines(text, (raw) => {
    const size: string = raw.Size ?? raw.VirtualSize ?? "";
    return {
      id: shortId(raw.ID ?? ""),
      repository: raw.Repository ?? "<none>",
      tag: raw.Tag ?? "<none>",
      size,
      size_bytes: parseHumanSize(size),
      created: raw.CreatedAt ?? raw.CreatedSince ?? ""
    };
  });
}

export function parseEvent(line: string): DockerEvent | undefined {
  return readLine(line, (raw) => typeof raw.Action === "string" ? {
    type: raw.Type ?? "container",
    action: eventAction(raw.Action),
    id: raw.id ?? raw.Actor?.ID ?? "",
    name: raw.Actor?.Attributes?.name,
    image: raw.Actor?.Attributes?.image ?? raw.from,
    time: typeof raw.time === "number" ? raw.time : Date.now() / 1000
  } : undefined);
}

/** Docker adds the command of an exec behind a colon. Only the result of a health check may follow one. */
function eventAction(action: string) {
  return /^health_status: [a-z]+$/.test(action) ? action : action.split(":", 1)[0];
}

type Json = ReturnType<typeof JSON.parse>;

/** One result per line. A line that cannot be read is left out. */
function readLines<T>(text: string, read: (raw: Json) => T): T[] {
  return text.split("\n").flatMap((line) => readLine(line, read) ?? []);
}

function readLine<T>(line: string, read: (raw: Json) => T): T | undefined {
  try {
    return read(JSON.parse(line));
  } catch {
    return undefined;
  }
}

function parseSizeField(s: string): { size_bytes: number; virtual_bytes: number } {
  // Format: "32MB (virtual 1.2GB)" or "0B"
  if (!s) return { size_bytes: 0, virtual_bytes: 0 };
  const m = /^([\d.]+\s?[kKmMgGtT]?[bB])(?:\s*\(virtual\s+([\d.]+\s?[kKmMgGtT]?[bB])\))?/.exec(s);
  if (!m) return { size_bytes: 0, virtual_bytes: 0 };
  return {
    size_bytes: parseHumanSize(m[1] ?? ""),
    virtual_bytes: parseHumanSize(m[2] ?? m[1] ?? "")
  };
}

function parseHumanSize(s: string): number {
  if (!s) return 0;
  const m = /^([\d.]+)\s?([kKmMgGtT]?)[bB]?$/.exec(s.trim());
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  const mul =
    unit === "k" ? 1024 :
    unit === "m" ? 1024 * 1024 :
    unit === "g" ? 1024 * 1024 * 1024 :
    unit === "t" ? 1024 * 1024 * 1024 * 1024 :
    1;
  return Math.round(n * mul);
}

function shortId(id: string): string {
  return id.replace(/^sha256:/, "").slice(0, 12);
}

function parsePorts(s: string): DockerPortMap[] {
  // Examples:
  //   "0.0.0.0:8080->80/tcp, :::8080->80/tcp"
  //   "80/tcp"
  //   "" (empty)
  if (!s) return [];
  const out: DockerPortMap[] = [];
  const seen = new Set<string>();
  for (const piece of s.split(",")) {
    const t = piece.trim();
    if (!t) continue;
    const m = /^(?:([\w.:\[\]]+):(\d+)->)?(\d+)\/(tcp|udp)$/i.exec(t);
    if (!m) continue;
    const host_ip = m[1] ?? "";
    const host_port = m[2] ? Number(m[2]) : null;
    const container_port = Number(m[3]);
    const proto = m[4].toUpperCase();
    const key = `${host_ip}:${host_port}:${container_port}:${proto}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ host_ip, host_port, container_port, proto });
  }
  return out;
}
