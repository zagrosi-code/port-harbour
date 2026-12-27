import type { Reach } from "../../../src/reach";

/** Colours a word that tells a state, by a class of `lists.css`. Everything else has the colour of the text around it. */
export type Tone = "ok" | "warn" | "bad" | "dim";

export const HEALTH_TONES: Record<string, Tone> = { healthy: "ok", starting: "warn", unhealthy: "bad" };

export const REACH_TONES: Record<Reach, Tone> = { Localhost: "dim", Network: "warn", Internet: "bad" };

/** For what Docker has done to a container or an image. */
export function actionTone(action: string): Tone | undefined {
  switch (action) {
    case "start":
    case "create":
      return "ok";
    case "die":
    case "stop":
    case "kill":
      return "bad";
    case "pause":
      return "warn";
    case "pull":
      return undefined;
    default:
      return "dim";
  }
}
