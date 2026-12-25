import type { Change, Chime } from "../../src/changes";
import type { ContainerAction, DockerContainer, DockerEvent, DockerImage, DockerSnapshot } from "../../src/docker";
import { isListener, type RowRef, type SocketRow as Conn, type Snapshot } from "../../src/listeners";
import type { LogScope } from "../../src/log";
import type { RowAction } from "../../src/rows";
import type { WatchedPort } from "../../src/watches";
export type { Conn, DockerContainer, DockerEvent, DockerImage, DockerSnapshot, Snapshot };
export { activityLabel, ageLabel, forwardLabel, routeLabel, statusLabel } from "../../src/rows";

export type HostMessage =
  | { type: "controls"; muted: boolean; visible: boolean; closed: boolean; docker: boolean; remote?: string }
  | { type: "snapshot"; data: Snapshot }
  | { type: "docker_snapshot"; data: DockerSnapshot }
  | { type: "docker_event"; data: DockerEvent }
  | { type: "error"; message: string }
  | { type: "info"; message: string };

export type WebviewMessage =
  | { type: "ready" | "syncControls" | "close" | "reopen" | "tidyUp" }
  | { type: "mute"; muted: boolean }
  | ({ type: "markForward"; marked: boolean } & RowRef)
  | ({ type: "rowAction"; action: RowAction } & RowRef)
  | { type: "containerAction"; action: ContainerAction; id: string; port?: number }
  | { type: "restartScanner" };

export type AudioChannel = "horn" | "birds" | "waves" | "music";

export interface AudioSettings {
  master: number;
  horn: boolean;
  birds: boolean;
  waves: boolean;
  music: boolean;
}

export const THEME_NAMES = ["mediterranean", "tokyo", "caribbean", "scandinavian"] as const;
export const WEATHER_NAMES = ["clear", "rain", "storm", "fog"] as const;
export type ThemeKind = (typeof THEME_NAMES)[number];
export type WeatherKind = (typeof WEATHER_NAMES)[number];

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

/** The chosen listener. Every choice makes a new one, because the same listener can be chosen again. */
export interface Selection {
  key: string | null;
}

export function connKey(c: Conn): string {
  return `${c.proto}${c.ipv6 ? "6" : ""}:${c.local}->${c.remote}#${c.pid ?? "?"}`;
}

// A partial snapshot can establish a lower bound, never an exact total.
export function clientTotal(rows: Conn[]): string {
  let total = 0;
  let known = false;
  let unknown = false;
  for (const c of rows) {
    if (!isListener(c)) continue;
    if (c.clients === undefined) unknown = true;
    else {
      known = true;
      total += c.clients;
    }
  }
  if (!unknown) return String(total);
  return known ? total + "+" : "?";
}

export type { Change, WatchedPort };

/** What the host says about the log and the watches. `show` asks for a listener or, without one, for the log. */
export type LogMessage =
  | { type: "log"; entries: Change[] }
  | { type: "watches"; watches: WatchedPort[] }
  | { type: "chimes"; chimes: Chime[] }
  | { type: "show"; row?: Conn };

export type LogRequest =
  | { type: "exportLog"; scope: LogScope; query: string }
  | { type: "clearLog" }
  | { type: "endWatch"; port: number };
