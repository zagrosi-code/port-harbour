import { useEffect, useState } from "react";
import type { ExpectedPort } from "../../src/expected";
import { counted } from "../../src/text";
import { audio } from "./audio";
import type { DockerEvent, DockerSnapshot, HostMessage, LogMessage, Snapshot } from "./types";
import { vscode } from "./vscode";

/** What the host last reported, with a chime for every port that opens or closes. */
export function useHostMessages() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [docker, setDocker] = useState<DockerSnapshot | null>(null);
  const [expected, setExpected] = useState<ExpectedPort[]>([]);
  const [recentEvents, setRecentEvents] = useState<DockerEvent[]>([]);
  const [status, setStatus] = useState<string>("waiting for scanner...");

  useEffect(() => {
    const onMessage = (e: MessageEvent<HostMessage | LogMessage>) => {
      const msg = e.data;
      switch (msg?.type) {
        case "snapshot":
          setSnapshot(msg.data);
          setStatus(`live · ${counted(msg.data.conns.length, "socket")} · scan ${msg.data.scan_ms}ms`);
          break;
        case "chimes":
          for (const { port, opening } of msg.chimes) audio.playPortChime(port, opening);
          break;
        case "docker_snapshot":
          setDocker(msg.data);
          break;
        case "expected":
          setExpected(msg.ports);
          break;
        case "controls":
          // Turned off, Docker has nothing more to say, and what it said last goes stale.
          if (msg.docker) break;
          setDocker(null);
          setRecentEvents([]);
          break;
        case "docker_event":
          setRecentEvents((prev) => [msg.data, ...prev].slice(0, 20));
          // The scene draws anew for another snapshot, and the event has to get into its ticker now.
          setDocker((latest) => latest && { ...latest });
          audio.onDockerEvent(msg.data);
          break;
        case "error":
          setSnapshot(null);
          setStatus(`error: ${msg.message}`);
          break;
        case "info":
          setSnapshot(null);
          setStatus(msg.message);
          break;
      }
    };
    window.addEventListener("message", onMessage);
    vscode().postMessage({ type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return { snapshot, docker, expected, recentEvents, status };
}
