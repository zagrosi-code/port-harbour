import type { SocketRow as Conn, Snapshot } from "../../src/listeners";
export type { Conn, Snapshot };

export interface DockerPortMap {
  host_ip: string;
  host_port: number | null;
  container_port: number;
  proto: string;
}

export interface DockerContainer {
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

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  size_bytes: number;
  created: string;
}

export interface DockerSnapshot {
  available: boolean;
  containers: DockerContainer[];
  images: DockerImage[];
  scan_ms: number;
}

export interface DockerEvent {
  type: string;
  action: string;
  id: string;
  name?: string;
  image?: string;
  time: number;
}

export type HostMessage =
  | { type: "controls"; muted: boolean; visible: boolean; closed: boolean; remote?: string }
  | { type: "snapshot"; data: Snapshot }
  | { type: "docker_snapshot"; data: DockerSnapshot }
  | { type: "docker_event"; data: DockerEvent }
  | { type: "error"; message: string }
  | { type: "info"; message: string };

export type WebviewMessage =
  | { type: "ready" | "syncControls" | "close" | "reopen" }
  | { type: "mute"; muted: boolean }
  | { type: "markForward"; marked: boolean; local: string; ipv6: boolean; pid: number | null; process: string; user: string }
  | { type: "restartScanner" }
  | { type: "killPid"; pid: number }
  | { type: "setAudio"; channel: AudioChannel; on: boolean }
  | { type: "setVolume"; value: number };

export type AudioChannel = "horn" | "birds" | "waves" | "music";

export interface AudioSettings {
  master: number;
  horn: boolean;
  birds: boolean;
  waves: boolean;
  music: boolean;
}

export type WeatherKind = "clear" | "rain" | "storm" | "fog";
export type ThemeKind = "mediterranean" | "tokyo" | "caribbean" | "scandinavian";

export interface SceneSettings {
  weather: WeatherKind;
  theme: ThemeKind;
  heatMap: boolean;
  paused: boolean;
  networkGraph: boolean;
}

export function defaultSceneSettings(): SceneSettings {
  return {
    weather: "clear",
    theme: "mediterranean",
    heatMap: false,
    paused: false,
    networkGraph: false
  };
}

export function connKey(c: Conn): string {
  return `${c.proto}${c.ipv6 ? "6" : ""}:${c.local}->${c.remote}#${c.pid ?? "?"}`;
}

export function forwardLabel(c: Conn): string {
  if (!c.forward) return "";
  const label = { ssh: "SSH", socks: "SOCKS", kubectl: "kubectl", marked: "Marked" }[c.forward.kind];
  return label + " forward" + (c.forward.target_port ? " → " + c.forward.target_port : "");
}

export function activityLabel(c: Conn): string {
  if (c.proto !== "TCP" || c.state !== "LISTEN") return "";
  if (c.clients === undefined) return "Unknown";
  return c.clients ? `Connected · ${c.clients}` : "Idle";
}

// A partial snapshot can establish a lower bound, never an exact total.
export function clientTotal(rows: Conn[]): string {
  let total = 0;
  let known = false;
  let unknown = false;
  for (const c of rows) {
    if (c.proto !== "TCP" || c.state !== "LISTEN") continue;
    if (c.clients === undefined) unknown = true;
    else {
      known = true;
      total += c.clients;
    }
  }
  if (!unknown) return String(total);
  return known ? total + "+" : "?";
}
