import { useEffect, useRef } from "react";
import type { VesselKind } from "./harbor/fleet";

/** What each vessel is called, and what it stands for. */
const FLEET: Record<VesselKind, [name: string, meaning: string]> = {
  frontend: ["Sailing boat", "a front end, such as Vite or Next.js"],
  api: ["Ferry", "an API or another web server, such as Express or Django"],
  database: ["Tanker", "a database or a queue, such as PostgreSQL or Kafka"],
  container: ["Freighter", "a container’s port"],
  forward: ["Yacht", "a forward, moored while it has no clients and with a party aboard while it has some"],
  ghost: ["Ghost ship", "a development server left over from earlier work, without clients and from a project that is not open in any window that Port Harbour knows of"],
  plain: ["Trawler", "any other process"]
};

const EMPTY_BERTH = ["Empty berth", "a port that this project expects, as long as nothing listens there"];
const PILOT_BOAT = ["Pilot boat", "a server is on its way to an empty berth. After a minute without one, it says LATE"];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      id="harbour-help"
      aria-labelledby="harbour-help-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      style={{
        background: "var(--panel)",
        color: "var(--text)",
        border: "2px solid var(--pink)",
        padding: 0,
        width: "min(480px, calc(100% - 24px))",
        maxHeight: "calc(100% - 24px)",
        fontFamily: "inherit",
        fontSize: 13,
        lineHeight: 1.7
      }}
    >
      <header style={{
        position: "sticky", top: 0, background: "var(--panel)", padding: "12px 14px 6px",
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8
      }}>
        <h2 id="harbour-help-title" style={{ color: "var(--pink)", margin: 0, fontSize: 16, letterSpacing: 1 }}>
          PORT HARBOUR
        </h2>
        <button
          aria-label="Close help"
          onClick={() => dialog.current?.close()}
          style={{
            fontFamily: "inherit", fontSize: 12, cursor: "pointer", color: "var(--text)",
            border: "1px solid var(--close-edge)", background: "transparent", padding: "4px 8px"
          }}
        >
          Close
        </button>
      </header>
      <div style={{ padding: "6px 14px 12px" }}>
        <p style={{ margin: "0 0 10px" }}>
          Your dev machine as a living pixel-art harbour. Every listening port is a vessel with its number on the hull, and
          one with a wake has clients.
        </p>
        <ul style={{ paddingLeft: 18, margin: "0 0 12px" }}>
          {[...Object.values(FLEET), EMPTY_BERTH, PILOT_BOAT].map(([name, meaning]) => (
            <li key={name}><strong style={{ color: "var(--yellow)" }}>{name}</strong>: {meaning}</li>
          ))}
        </ul>
        <ul style={{ paddingLeft: 18, margin: "0 0 12px" }}>
          <li>📂 Open the sidebar with the <kbd>◀</kbd> arrow on the right.</li>
          <li>Open Sockets to mark a forward from VS Code’s Ports view, or to tidy up leftover servers.</li>
          <li>
            Run Suggest Expected Ports from the Command Palette to pick the ports of this project. A vessel that says TAKEN
            belongs to another project or program and lies where this one expects its own.
          </li>
          <li>
            Click an empty berth to start its server. You pick a VS Code task or a Compose service once, and the button names it
            from then on. Start missing… in Sockets lists all that are not there.
          </li>
          <li>Open Docker to start, stop or restart a container and follow its logs.</li>
          <li>
            Open Log to see what started, stopped, restarted or took over a port. With Watch port in a listener’s details,
            VS Code tells you when its server stops, comes back or gives way to another one, also with every view closed.
          </li>
          <li>Mute and Close apply to both harbour views in this window.</li>
          <li>🏛️ Red palazzo = Docker (windows = containers)</li>
          <li>🏘️ Buildings = processes; hover for info</li>
          <li>👑 Click Mikaela in the bell tower for a surprise</li>
          <li>🎵 Click the jukebox to toggle music</li>
          <li>🎮 Konami code → CRT mode</li>
          <li>“Pause world” in Settings stops all motion. So does asking your system for less motion.</li>
        </ul>
        <h3 style={{ color: "var(--pink)", margin: "0 0 4px", fontSize: 13 }}>Without a mouse</h3>
        <ul style={{ paddingLeft: 18, margin: "0 0 12px" }}>
          <li>
            <kbd>Tab</kbd> leads to the picture. The arrow keys go from vessel to vessel, then to the buildings and the
            scenery, <kbd>Home</kbd> to the first and <kbd>End</kbd> to the last.
          </li>
          <li>
            <kbd>Enter</kbd> or <kbd>Space</kbd> does what a click does. <kbd>Esc</kbd> leads on to what starts a chosen berth, or
            else to the sidebar.
          </li>
          <li>
            <kbd>+</kbd> and <kbd>-</kbd> zoom, <kbd>0</kbd> goes back to the usual size, and <kbd>Shift</kbd> with an
            arrow key moves the view.
          </li>
        </ul>
      </div>
    </dialog>
  );
}
