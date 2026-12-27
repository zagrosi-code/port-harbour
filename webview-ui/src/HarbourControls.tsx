import { counted } from "../../src/text";
import { audio } from "./audio";
import type { DockerSnapshot } from "./types";
import { vscode } from "./vscode";

export function HarbourControls({ status, scanMs, still, remote, docker, dockerEnabled, muted, onToggleMute, onHelp }: {
  status: string;
  /** How long the last scan took. */
  scanMs?: number;
  still: boolean;
  remote?: string;
  docker: DockerSnapshot | null;
  dockerEnabled: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onHelp: () => void;
}) {
  const missing = dockerEnabled ? "not detected" : "off";
  // The time is another one after every scan, and that is motion too.
  const line = still || scanMs === undefined ? status : `${status} · last scan ${scanMs} ms`;
  return (
    <footer className="harbour-controls">
      <button aria-label="Show help" title="Help" onClick={onHelp}>?</button>
      <span className="scan-status" title={line}>
        {remote && <strong>{remote} · </strong>}{line}
      </span>
      <span className="docker-status">
        Docker · {docker?.available ? `${counted(docker.containers.length, "container")} · ${counted(docker.images.length, "image")}` : missing}
      </span>
      <button aria-pressed={muted} onClick={onToggleMute} title={muted ? "Unmute both harbour views" : "Mute both harbour views"}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M2 6h3l4-3v10l-4-3H2z" />
          <path d={muted ? "m11 6 4 4m0-4-4 4" : "M11 6q2 2 0 4m2-6q4 4 0 8"} />
        </svg>
        {muted ? "Unmute" : "Mute"}
      </button>
      <button title="Stop Port Harbour in this window" aria-label="Close Harbour" onClick={() => {
        audio.setBlocked(true);
        vscode().postMessage({ type: "close" });
      }}>
        <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="m2.5 2.5 9 9m0-9-9 9" />
        </svg>
        Close
      </button>
    </footer>
  );
}
