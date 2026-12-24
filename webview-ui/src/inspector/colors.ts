export const NEON = {
  pink: "#ff00aa",
  cyan: "#00f5ff",
  green: "#39ff14",
  yellow: "#ffde3c",
  purple: "#b464ff",
  red: "#ff4060",
  orange: "#ff8c28",
  bgPanel: "#0e0620",
  border: "#2a1452",
  text: "#e6e6f0",
  dim: "#ada1ca"
};

export const HEALTH_COLORS = { healthy: NEON.green, starting: NEON.yellow, unhealthy: NEON.red };

export function portColor(port: number): string {
  if (port < 1024) return NEON.red;
  if (port < 49152) return NEON.yellow;
  return NEON.green;
}

export function stateColor(state: string): string {
  switch (state) {
    case "LISTEN":
      return NEON.green;
    case "ESTABLISHED":
      return NEON.cyan;
    case "TIME_WAIT":
    case "CLOSE_WAIT":
      return NEON.yellow;
    default:
      return NEON.dim;
  }
}

export function actionColor(action: string): string {
  switch (action) {
    case "start":
    case "create":
      return NEON.green;
    case "die":
    case "stop":
    case "kill":
      return NEON.red;
    case "pause":
      return NEON.yellow;
    case "pull":
      return NEON.cyan;
    default:
      return NEON.dim;
  }
}

export function rotatingNeon(idx: number): string {
  const colors = [NEON.pink, NEON.cyan, NEON.purple, NEON.green, NEON.yellow];
  return colors[idx % colors.length];
}
