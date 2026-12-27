import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ExpectedPort } from "../../src/expected";
import { Brand } from "./Brand";
import { ARROW, Pixels } from "./pixels";
import { Tally } from "./Tally";
import { AboutTab } from "./inspector/AboutTab";
import { DockerTab } from "./inspector/DockerTab";
import { LogTab } from "./inspector/LogTab";
import { SettingsTab } from "./inspector/SettingsTab";
import { SocketsTab } from "./inspector/SocketsTab";
import { deriveStats } from "./inspector/sockets";
import { chosenAt, connKey } from "./types";
import type {
  AudioSettings,
  DockerEvent,
  DockerSnapshot,
  SceneSettings,
  Selection,
  Snapshot
} from "./types";
import { focusLate } from "./useFocusReturn";
import { useLog } from "./useLog";

interface Props {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  dockerEnabled: boolean;
  expected: readonly ExpectedPort[];
  selection: Selection;
  recentEvents: DockerEvent[];
  audioSettings: AudioSettings;
  sceneSettings: SceneSettings;
  open: boolean;
  onToggleOpen: () => void;
  tab: TabKey;
  onTab: (tab: TabKey) => void;
  /** VS Code leads to something in here, which has to come into sight. */
  onShow: () => void;
  onAudioChange: (s: AudioSettings) => void;
  onSceneChange: (s: SceneSettings) => void;
  onSelect: (key: string | null) => void;
}

export type TabKey = "sockets" | "docker" | "log" | "settings" | "about";
const TAB_NAMES: Record<TabKey, string> = { sockets: "Ports", docker: "Docker", log: "Log", settings: "Settings", about: "About" };

export function Sidebar({
  snapshot,
  docker,
  dockerEnabled,
  expected,
  selection,
  recentEvents,
  audioSettings,
  sceneSettings,
  open,
  onToggleOpen,
  tab,
  onTab,
  onShow,
  onAudioChange,
  onSceneChange,
  onSelect
}: Props) {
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
      onShow();
      onTab(row ? "sockets" : "log");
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
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [tab, visits]);
  // The details are at the top. Whoever comes to the chosen port later is no reason to go there.
  useEffect(() => {
    if (selection.key && tab === "sockets" && content.current) content.current.scrollTop = 0;
  }, [selection]);
  const { conn: selected = null, berth } = useMemo(
    () => chosenAt(selection.key, snapshot?.conns ?? [], expected), [snapshot, selection, expected]
  );
  const stats = useMemo(() => deriveStats(snapshot), [snapshot]);

  if (!open) {
    return (
      <button className="unfold" data-anchor onClick={onToggleOpen} title="Open sidebar" aria-label="Expand sidebar">
        <Pixels picture={ARROW.left} scale={2} />
        <span>All ports</span>
      </button>
    );
  }

  return (
    <aside>
      <header className="masthead">
        <Brand />
        <Tally snapshot={snapshot} docker={docker} expected={expected} />
        <button onClick={onToggleOpen} title="Close sidebar" aria-label="Collapse sidebar"><Pixels picture={ARROW.right} scale={2} /></button>
      </header>

      {/* Tab strip */}
      <div className="tabs">
        {(Object.keys(TAB_NAMES) as TabKey[]).map((t) => (
          <button key={t} data-anchor={tab === t || undefined} aria-pressed={tab === t} onClick={() => onTab(t)}>
            {TAB_NAMES[t]}
          </button>
        ))}
      </div>

      {/* About has no control for the keyboard to stop at, so there the panel takes it and scrolls. */}
      <div ref={content} className="tab-panel" {...(tab === "about" && { tabIndex: 0, role: "region", "aria-label": "About" })}>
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
      </div>
    </aside>
  );
}
