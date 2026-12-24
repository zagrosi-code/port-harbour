import { useEffect, useRef } from "react";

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
        background: "#0e0620",
        color: "#e6e6f0",
        border: "2px solid #ff00aa",
        padding: 0,
        width: "min(480px, calc(100% - 24px))",
        maxHeight: "calc(100% - 24px)",
        fontFamily: "inherit",
        fontSize: 13,
        lineHeight: 1.7
      }}
    >
      <header style={{
        position: "sticky", top: 0, background: "#0e0620", padding: "12px 14px 6px",
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8
      }}>
        <h2 id="harbour-help-title" style={{ color: "#ff00aa", margin: 0, fontSize: 16, letterSpacing: 1 }}>
          PORT HARBOUR
        </h2>
        <button
          aria-label="Close help"
          onClick={() => dialog.current?.close()}
          style={{
            fontFamily: "inherit", fontSize: 12, cursor: "pointer", color: "#e6e6f0",
            border: "1px solid #8c82aa", background: "transparent", padding: "4px 8px"
          }}
        >
          Close
        </button>
      </header>
      <div style={{ padding: "6px 14px 12px" }}>
        <p style={{ margin: "0 0 10px" }}>
          Your dev machine as a living pixel-art harbour.
        </p>
        <ul style={{ paddingLeft: 18, margin: "0 0 12px" }}>
          <li>Small boats, including blue-striped motorboats, represent processes. Long yachts with a raised bridge represent forwards.</li>
          <li>Moored yachts have no observed clients. A party means a TCP connection is open.</li>
          <li>Open Sockets to mark a forward from VS Code’s Ports view.</li>
          <li>Open Docker to start, stop or restart a container and follow its logs.</li>
          <li>Mute and Close apply to both harbour views in this window.</li>
          <li>🏛️ Red palazzo = Docker (windows = containers)</li>
          <li>🏘️ Buildings = processes; hover for info</li>
          <li>👑 Click Mikaela in the bell tower for a surprise</li>
          <li>🎵 Click the jukebox to toggle music</li>
          <li>📂 Open sidebar w/ <kbd>◀</kbd> arrow on right</li>
          <li>🎮 Konami code → CRT mode</li>
        </ul>
      </div>
    </dialog>
  );
}
