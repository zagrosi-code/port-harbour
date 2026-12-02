import { defaultAudioSettings } from "./audio";
import { defaultSceneSettings, type AudioSettings, type SceneSettings } from "./types";

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

// Profiles and VS Code's persisted state can come from a different extension version.
export function readAudioSettings(value: unknown, fallback = defaultAudioSettings()): AudioSettings {
  const { master, horn, birds, waves, music } = object(value);
  return {
    master: typeof master === "number" && Number.isFinite(master) ? Math.max(0, Math.min(1, master)) : fallback.master,
    horn: typeof horn === "boolean" ? horn : fallback.horn,
    birds: typeof birds === "boolean" ? birds : fallback.birds,
    waves: typeof waves === "boolean" ? waves : fallback.waves,
    music: typeof music === "boolean" ? music : fallback.music
  };
}

export function readSceneSettings(value: unknown, fallback = defaultSceneSettings()): SceneSettings {
  const { theme, weather, heatMap, paused, networkGraph } = object(value);
  return {
    theme: theme === "mediterranean" || theme === "tokyo" || theme === "caribbean" || theme === "scandinavian"
      ? theme : fallback.theme,
    weather: weather === "clear" || weather === "rain" || weather === "storm" || weather === "fog"
      ? weather : fallback.weather,
    heatMap: typeof heatMap === "boolean" ? heatMap : fallback.heatMap,
    paused: typeof paused === "boolean" ? paused : fallback.paused,
    networkGraph: typeof networkGraph === "boolean" ? networkGraph : fallback.networkGraph
  };
}
