// Watches Docker through its command line: a poll for containers and images, and the event stream.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { DockerContainer, DockerEvent, DockerImage, DockerSnapshot } from "./docker";
import { listContainers, listImages } from "./dockerCli";
import { parseEvent } from "./dockerOutput";

type DockerMessage =
  | { type: "snapshot"; data: DockerSnapshot }
  | { type: "event"; data: DockerEvent };

export class DockerScanner {
  private interval: NodeJS.Timeout | undefined;
  private eventsChild: ChildProcess | undefined;
  private poll: AbortController | undefined;
  private disposed = false;

  constructor(
    private readonly listener: (msg: DockerMessage) => void,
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
    let containers: DockerContainer[] = [];
    let images: DockerImage[] = [];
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
      if (this.disposed || this.eventsChild !== events) return;
      const event = parseEvent(line);
      if (event) this.listener({ type: "event", data: event });
    });
    const clear = () => {
      if (this.eventsChild === events) this.eventsChild = undefined;
    };
    events.on("close", clear);
    events.on("error", clear);
  }
}
