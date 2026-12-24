import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isUp } from "../../src/docker";
import type { ExpectedPort } from "../../src/expected";
import { counted } from "../../src/text";
import { AboutTab } from "./inspector/AboutTab";
import { DockerTab } from "./inspector/DockerTab";
import { LogTab } from "./inspector/LogTab";
import { SettingsTab } from "./inspector/SettingsTab";
import { SocketsTab } from "./inspector/SocketsTab";
import { NEON } from "./inspector/colors";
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
import { focusLate } from "./useFocusReturn";
import { useLog } from "./useLog";

interface Props {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  dockerEnabled: boolean;
  expected: readonly ExpectedPort[];
  selected: Conn | null;
  /** The port of the empty berth that is chosen, if one is. */
  berth?: number;
  recentEvents: DockerEvent[];
  audioSettings: AudioSettings;
  sceneSettings: SceneSettings;
  open: boolean;
  onToggleOpen: () => void;
  onAudioChange: (s: AudioSettings) => void;
  onSceneChange: (s: SceneSettings) => void;
  onSelect: (key: string | null) => void;
}

type TabKey = "sockets" | "docker" | "log" | "settings" | "about";

export function Sidebar({
  snapshot,
  docker,
  dockerEnabled,
  expected,
  selected,
  berth,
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
  const [logFilter, setLogFilter] = useState("");
  /** How often VS Code has led here to the log, which then has to show its newest entries. */
  const [visits, setVisits] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  /** Set while VS Code has led here to a listener that is not in sight yet. */
  const isAwaited = useRef(false);
  const { log, watches, visible } = useLog((row) => {
    flushSync(() => {
      if (!open) onToggleOpen();
      setTab(row ? "sockets" : "log");
      if (row) onSelect(connKey(row));
      else {
        setLogFilter("");
        setVisits(visits + 1);
      }
    });
    const target = content.current?.querySelector<HTMLElement>(row ? ".selected-socket" : ".log");
    target?.focus();
    isAwaited.current = !target;
  });
  // A page that has only just opened shows no listener before the first scan.
  useEffect(() => {
    if (!snapshot || !isAwaited.current) return;
    isAwaited.current = false;
    focusLate(content.current?.querySelector<HTMLElement>(".selected-socket"));
  }, [snapshot]);
  const selection = selected ? connKey(selected) : berth;
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [tab, visits]);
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
            {[
              counted(stats.total, "socket"), counted(docker?.containers.filter(isUp).length ?? 0, "container"),
              counted(stats.clients, "client")
            ].join(" · ")}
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
      <div className="tabs">
        {(["sockets", "docker", "log", "settings", "about"] as TabKey[]).map((t) => (
          <button key={t} data-anchor={tab === t || undefined} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      <TabPanel name={tab} content={content}>
        {tab === "sockets" && (
          <SocketsTab
            snapshot={snapshot}
            containers={docker?.containers}
            expected={expected}
            selected={selected}
            berth={berth}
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
        {tab === "log" && (
          <LogTab key={visits} log={log} watches={watches} visible={visible} query={logFilter} setQuery={setLogFilter} />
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
      </TabPanel>
    </aside>
  );
}

/** What the chosen tab shows. About has no control for the keyboard to stop at, so there the panel takes it and scrolls. */
export function TabPanel({ name, content, children }: {
  name: TabKey;
  content?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
}) {
  return (
    <div ref={content} className="tab-panel" {...(name === "about" && { tabIndex: 0, role: "region", "aria-label": "About" })}>
      {children}
    </div>
  );
}
