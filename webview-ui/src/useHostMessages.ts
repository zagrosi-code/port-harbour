import { useEffect, useRef, useState } from "react";
import { audio } from "./audio";
import type { DockerEvent, DockerSnapshot, HostMessage, Snapshot } from "./types";
import { vscode } from "./vscode";

function portKeySet(s: Snapshot | null): Set<string> {
  const out = new Set<string>();
  if (!s) return out;
  for (const c of s.conns) if (c.state === "LISTEN") out.add(`${c.proto}:${c.port}`);
  return out;
}

/** What the host last reported, with a chime for every port that opens or closes. */
export function useHostMessages() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [docker, setDocker] = useState<DockerSnapshot | null>(null);
  const [recentEvents, setRecentEvents] = useState<DockerEvent[]>([]);
  const [status, setStatus] = useState<string>("waiting for scanner...");
  const prevPortsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onMessage = (e: MessageEvent<HostMessage>) => {
      const msg = e.data;
      switch (msg?.type) {
        case "snapshot": {
          const newSet = portKeySet(msg.data);
          const old = prevPortsRef.current;
          // Detect newly-opened LISTEN ports → chime.
          for (const k of newSet) {
            if (!old.has(k)) {
              const port = Number(k.split(":")[1]);
              if (!Number.isNaN(port)) audio.playPortChime(port, true);
            }
          }
          // Detect closed ports → low chime.
          for (const k of old) {
            if (!newSet.has(k)) {
              const port = Number(k.split(":")[1]);
              if (!Number.isNaN(port)) audio.playPortChime(port, false);
            }
          }
          prevPortsRef.current = newSet;
          setSnapshot(msg.data);
          setStatus(
            `live · ${msg.data.conns.length} sockets · scan ${msg.data.scan_ms}ms`
          );
          break;
        }
        case "docker_snapshot":
          setDocker(msg.data);
          break;
        case "controls":
          // Turned off, Docker has nothing more to say, and what it said last goes stale.
          if (msg.docker) break;
          setDocker(null);
          setRecentEvents([]);
          break;
        case "docker_event":
          setRecentEvents((prev) => [msg.data, ...prev].slice(0, 20));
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

  return { snapshot, docker, recentEvents, status };
}
