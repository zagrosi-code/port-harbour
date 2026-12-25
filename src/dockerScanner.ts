// Watches Docker through its command line: a poll for containers and images, and the event stream.
import { createInterface } from "node:readline";
import type { DockerEvent, DockerSnapshot } from "./docker";
import { followEvents, listContainers, listImages, LOOK_SECONDS } from "./dockerCli";
import { parseEvent } from "./dockerOutput";

type DockerMessage =
  | { type: "snapshot"; data: DockerSnapshot; engine?: string }
  | { type: "event"; data: DockerEvent };

export class DockerScanner {
  private interval: NodeJS.Timeout | undefined;
  private eventsChild: ReturnType<typeof followEvents> | undefined;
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

  /** Asks again now. A poll under way may have begun before what this one is to find. */
  refresh() {
    this.poll?.abort();
    this.poll = undefined;
    void this.tick();
  }

  dispose() {
    this.disposed = true;
    this.poll?.abort();
    this.poll = undefined;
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
    // While one poll hangs, no other starts and the views show old data.
    AbortSignal.timeout(LOOK_SECONDS * 1000).addEventListener("abort", () => poll.abort());
    const started = Date.now();
    let found: Omit<DockerSnapshot, "scan_ms">;
    let engine: string | undefined;
    try {
      const [listed, images] = await Promise.all([listContainers(poll.signal), listImages(poll.signal)]);
      found = { available: true, containers: listed.containers, images };
      engine = listed.engine;
    } catch (err) {
      // A failed command invalidates the pair; release its still-running sibling.
      poll.abort();
      found = { available: false, error: (err as Error).message, containers: [], images: [] };
    }
    if (this.poll !== poll) return;
    this.poll = undefined;
    if (found.available && !this.eventsChild) this.startEventsStream();
    this.listener({ type: "snapshot", data: { ...found, scan_ms: Date.now() - started }, engine });
  }

  private startEventsStream() {
    let events;
    try {
      events = followEvents();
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
