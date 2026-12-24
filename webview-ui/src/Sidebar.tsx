import { useEffect, useMemo, useRef, useState } from "react";
import { AboutTab } from "./inspector/AboutTab";
import { DockerTab } from "./inspector/DockerTab";
import { SettingsTab } from "./inspector/SettingsTab";
import { SocketsTab } from "./inspector/SocketsTab";
import { NEON } from "./inspector/colors";
import { isUp } from "./inspector/containers";
import { deriveStats } from "./inspector/sockets";
import { connKey } from "./types";
import type {
  AudioSettings,
  Conn,
  DockerEvent,
  DockerSnapshot,
  SceneSettings,
  Snapshot
} from "./types";

interface Props {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  dockerEnabled: boolean;
  selected: Conn | null;
  recentEvents: DockerEvent[];
  audioSettings: AudioSettings;
  sceneSettings: SceneSettings;
  open: boolean;
  onToggleOpen: () => void;
  onAudioChange: (s: AudioSettings) => void;
  onSceneChange: (s: SceneSettings) => void;
  onSelect: (c: Conn | null) => void;
}

type TabKey = "sockets" | "docker" | "settings" | "about";

export function Sidebar({
  snapshot,
  docker,
  dockerEnabled,
  selected,
  recentEvents,
  audioSettings,
  sceneSettings,
  open,
  onToggleOpen,
  onAudioChange,
  onSceneChange,
  onSelect
}: Props) {
  const [tab, setTab] = useState<TabKey>("sockets");
  const [filterText, setFilterText] = useState("");
  const [containerFilter, setContainerFilter] = useState("");
  const content = useRef<HTMLDivElement>(null);
  const selection = selected && connKey(selected);
  useEffect(() => {
    if (selection && tab === "sockets" && content.current) content.current.scrollTop = 0;
  }, [selection, tab]);
  const stats = useMemo(() => deriveStats(snapshot), [snapshot]);

  if (!open) {
    return (
      <button
        style={{
          background: NEON.bgPanel,
          border: "none",
          fontFamily: "inherit",
          borderLeft: `1px solid ${NEON.border}`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "8px 4px",
          cursor: "pointer"
        }}
        data-anchor
        onClick={onToggleOpen}
        title="Open sidebar"
        aria-label="Expand sidebar"
      >
        <span style={{ color: NEON.pink, fontSize: 16 }}>◀</span>
        <span
          style={{
            writingMode: "vertical-rl",
            transform: "rotate(180deg)",
            color: NEON.dim,
            fontSize: 10,
            marginTop: 8,
            letterSpacing: 2
          }}
        >
          PORT HARBOUR
        </span>
      </button>
    );
  }

  return (
    <aside
      style={{
        background: NEON.bgPanel,
        borderLeft: `1px solid ${NEON.border}`,
        display: "flex",
        flexDirection: "column",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: 1.45,
        height: "100%",
        minHeight: 0,
        overflow: "hidden"
      }}
    >
      {/* Compact header */}
      <header
        style={{
          padding: "10px 12px 8px",
          borderBottom: `1px solid ${NEON.border}`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center"
        }}
      >
        <div>
          <div
            style={{
              color: NEON.pink,
              fontWeight: 700,
              letterSpacing: 2,
              fontSize: 13
            }}
          >
            PORT HARBOUR
          </div>
          <div style={{ color: NEON.dim, fontSize: 10 }}>
            {stats.total} sockets · {docker?.containers.filter(isUp).length ?? 0} containers · {stats.clients} {stats.clients === "1" ? "client" : "clients"}
          </div>
        </div>
        <button
          onClick={onToggleOpen}
          style={{
            background: "transparent",
            border: "none",
            color: NEON.pink,
            fontSize: 14,
            cursor: "pointer"
          }}
          aria-label="Collapse sidebar"
        >
          ▶
        </button>
      </header>

      {/* Tab strip */}
      <div
        style={{
          display: "flex",
          borderBottom: `1px solid ${NEON.border}`,
          background: "#1a0d3a"
        }}
      >
        {(["sockets", "docker", "settings", "about"] as TabKey[]).map((t) => (
          <button
            key={t}
            data-anchor={tab === t || undefined}
            onClick={() => setTab(t)}
            style={{
              flex: 1,
              background: tab === t ? NEON.bgPanel : "transparent",
              border: "none",
              color: tab === t ? NEON.cyan : NEON.dim,
              padding: "8px 4px",
              fontSize: 10,
              letterSpacing: 1,
              cursor: "pointer",
              fontFamily: "inherit",
              textTransform: "uppercase",
              borderBottom: tab === t ? `2px solid ${NEON.cyan}` : "2px solid transparent"
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div ref={content} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "12px" }}>
        {tab === "sockets" && (
          <SocketsTab
            snapshot={snapshot}
            containers={docker?.containers}
            selected={selected}
            filterText={filterText}
            setFilterText={setFilterText}
            onSelect={onSelect}
          />
        )}
        {tab === "docker" && (
          <DockerTab
            docker={docker}
            enabled={dockerEnabled}
            filterText={containerFilter}
            setFilterText={setContainerFilter}
            recentEvents={recentEvents}
          />
        )}
        {tab === "settings" && (
          <SettingsTab
            sceneSettings={sceneSettings}
            audioSettings={audioSettings}
            onSceneChange={onSceneChange}
            onAudioChange={onAudioChange}
          />
        )}
        {tab === "about" && (
          <AboutTab snapshot={snapshot} docker={docker} stats={stats} />
        )}
      </div>
    </aside>
  );
}
