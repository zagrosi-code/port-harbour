// Spawns `docker` CLI safely via execFile/spawn (no shell, no injection risk).
// Inputs to docker subprocess are static; we never interpolate user-controlled
// strings into argv.

import { spawn, ChildProcess, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";

const execFileAsync = promisify(execFile);

export interface DockerPortMap {
  host_ip: string;
  host_port: number | null;
  container_port: number;
  proto: string;
}

export interface DockerContainerInfo {
  id: string;
  image: string;
  name: string;
  state: string;
  status: string;
  ports: DockerPortMap[];
  created: string;
  size_bytes: number;
  virtual_bytes: number;
}

export interface DockerImageInfo {
  id: string;
  repository: string;
  tag: string;
  size: string;
  size_bytes: number;
  created: string;
}

export interface DockerEventInfo {
  type: string;
  action: string;
  id: string;
  name?: string;
  image?: string;
  time: number;
}

export interface DockerSnapshot {
  available: boolean;
  containers: DockerContainerInfo[];
  images: DockerImageInfo[];
  scan_ms: number;
}

export type DockerListener =
  | { type: "snapshot"; data: DockerSnapshot }
  | { type: "event"; data: DockerEventInfo };

export class DockerScanner {
  private interval: NodeJS.Timeout | undefined;
  private eventsChild: ChildProcess | undefined;
  private poll: AbortController | undefined;
  private disposed = false;

  constructor(
    private readonly listener: (msg: DockerListener) => void,
    private readonly intervalMs = 3000
  ) {}

  start() {
    if (this.interval || this.disposed) return;
    void this.tick();
    this.interval = setInterval(() => this.tick(), this.intervalMs);
    this.startEventsStream();
  }

  dispose() {
    this.disposed = true;
    this.poll?.abort();
    if (this.interval) clearInterval(this.interval);
    this.interval = undefined;
    if (this.eventsChild) {
      try {
        this.eventsChild.kill("SIGTERM");
      } catch {
        /* ignore */
      }
      this.eventsChild = undefined;
    }
  }

  private async tick() {
    if (this.disposed || this.poll) return;
    const poll = new AbortController();
    this.poll = poll;
    const started = Date.now();
    let containers: DockerContainerInfo[] = [];
    let images: DockerImageInfo[] = [];
    let available = false;
    try {
      [containers, images] = await Promise.all([
        listContainers(poll.signal),
        listImages(poll.signal)
      ]);
      available = true;
    } catch {
      // A failed command invalidates the pair; release its still-running sibling.
      poll.abort();
    } finally {
      this.poll = undefined;
    }
    if (this.disposed) return;
    if (available && !this.eventsChild) this.startEventsStream();
    this.listener({ type: "snapshot", data: { available, containers, images, scan_ms: Date.now() - started } });
  }

  private startEventsStream() {
    let events;
    try {
      events = spawn("docker", ["events", "--format", "{{json .}}", "--filter", "type=container"],
        { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return;
    }
    this.eventsChild = events;
    createInterface({ input: events.stdout }).on("line", (line: string) => {
      if (this.disposed || this.eventsChild !== events || !line.trim()) return;
      let raw;
      try {
        raw = JSON.parse(line);
      } catch {
        return;
      }
      if (!raw || typeof raw.Action !== "string") return;
      this.listener({
        type: "event",
        data: {
          type: raw.Type ?? "container",
          action: raw.Action,
          id: raw.id ?? raw.Actor?.ID ?? "",
          name: raw.Actor?.Attributes?.name,
          image: raw.Actor?.Attributes?.image ?? raw.from,
          time: typeof raw.time === "number" ? raw.time : Date.now() / 1000
        }
      });
    });
    const clear = () => {
      if (this.eventsChild === events) this.eventsChild = undefined;
    };
    events.on("close", clear);
    events.on("error", clear);
  }
}

async function listContainers(signal: AbortSignal): Promise<DockerContainerInfo[]> {
  const { stdout } = await execFileAsync(
    "docker",
    ["ps", "-as", "--no-trunc", "--format", "{{json .}}"],
    { maxBuffer: 8 * 1024 * 1024, signal }
  );
  const out: DockerContainerInfo[] = [];
  for (const line of stdout.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      const raw = JSON.parse(t);
      const sizeField: string = raw.Size ?? "";
      const { size_bytes, virtual_bytes } = parseSizeField(sizeField);
      out.push({
        id: shortId(raw.ID ?? ""),
        image: raw.Image ?? "",
        name: raw.Names ?? raw.Name ?? "",
        state: (raw.State ?? raw.Status ?? "").toLowerCase().split(" ")[0],
        status: raw.Status ?? "",
        ports: parsePorts(raw.Ports ?? ""),
        created: raw.CreatedAt ?? raw.Created ?? "",
        size_bytes,
        virtual_bytes
      });
    } catch {
      /* skip */
    }
  }
  return out;
}

async function listImages(signal: AbortSignal): Promise<DockerImageInfo[]> {
  const { stdout } = await execFileAsync(
    "docker",
    ["images", "--no-trunc", "--format", "{{json .}}"],
    { maxBuffer: 8 * 1024 * 1024, signal }
  );
  const out: DockerImageInfo[] = [];
  for (const line of stdout.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      const raw = JSON.parse(t);
      const sizeStr: string = raw.Size ?? raw.VirtualSize ?? "";
      out.push({
        id: shortId(raw.ID ?? ""),
        repository: raw.Repository ?? "<none>",
        tag: raw.Tag ?? "<none>",
        size: sizeStr,
        size_bytes: parseHumanSize(sizeStr),
        created: raw.CreatedAt ?? raw.CreatedSince ?? ""
      });
    } catch {
      /* skip */
    }
  }
  return out;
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
