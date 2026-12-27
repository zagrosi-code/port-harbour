import "./theme.css";
import "./window.css";
import "./controls.css";
import "./inspector/lists.css";
import "./harbor/scene.css";
import { useEffect, useState } from "react";
import { BerthBar } from "./BerthBar";
import { DockerNews } from "./DockerNews";
import { Harbor } from "./Harbor";
import { HarbourControls } from "./HarbourControls";
import { HelpDialog } from "./HelpDialog";
import { Sidebar, type TabKey } from "./Sidebar";
import { Tally } from "./Tally";
import { useStill } from "./appearance";
import { audio } from "./audio";
import { readAudioSettings, readSceneSettings } from "./settings";
import type { HostMessage, Selection } from "./types";
import { useAmbientSound } from "./useAmbientSound";
import { useFocusReturn } from "./useFocusReturn";
import { useHostMessages } from "./useHostMessages";
import { useStartNews } from "./useStartNews";
import { loadPersistedState, savePersistedState, vscode } from "./vscode";

type Controls = Extract<HostMessage, { type: "controls" }>;

/** For whoever goes from heading to heading. The sidebar writes the same in sight, but only while it is open. */
const TITLE = <h1 className="unseen">Port Harbour</h1>;

export function App() {
  const [controls, setControls] = useState<Controls>({
    type: "controls", muted: false, visible: false, closed: false, docker: true
  });
  useEffect(() => {
    const sync = () => {
      audio.setBlocked(true);
      if (!document.hidden) vscode().postMessage({ type: "syncControls" });
    };
    const receive = ({ data }: MessageEvent<HostMessage>) => {
      if (data?.type !== "controls") return;
      audio.setBlocked(data.muted || data.closed || !data.visible || document.hidden);
      setControls(data);
    };
    window.addEventListener("message", receive);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      window.removeEventListener("message", receive);
      document.removeEventListener("visibilitychange", sync);
      audio.setBlocked(true);
    };
  }, []);
  useFocusReturn();

  if (controls.closed) {
    return (
      <main className="closed-harbour">
        {TITLE}
        <button data-anchor onClick={() => vscode().postMessage({ type: "reopen" })}>Open Harbour</button>
      </main>
    );
  }

  const toggleMute = () => {
    const muted = !controls.muted;
    audio.setBlocked(muted || !controls.visible || document.hidden);
    if (!muted) audio.prime();
    setControls({ ...controls, muted });
    vscode().postMessage({ type: "mute", muted });
  };
  return <Harbour muted={controls.muted} remote={controls.remote} dockerEnabled={controls.docker} toggleMute={toggleMute} />;
}

function Harbour({ muted, remote, dockerEnabled, toggleMute }: {
  muted: boolean;
  remote?: string;
  dockerEnabled: boolean;
  toggleMute: () => void;
}) {
  const { snapshot, docker, expected, recentEvents, status } = useHostMessages();
  const [selection, setSelection] = useState<Selection>({ key: null });
  const [audioSettings, setAudioSettings] = useState(() =>
    readAudioSettings(loadPersistedState("audio", null))
  );
  const [sceneSettings, setSceneSettings] = useState(() =>
    readSceneSettings(loadPersistedState("scene", null))
  );
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    loadPersistedState("sidebarOpen", false)
  );
  const [tab, setTab] = useState<TabKey>("sockets");
  const [showTutorial, setShowTutorial] = useState(() =>
    !loadPersistedState("hasSeenTutorial", false)
  );
  const [jukeboxSeen, setJukeboxSeen] = useState(() =>
    loadPersistedState("jukeboxSeen", false)
  );
  useEffect(() => savePersistedState("jukeboxSeen", jukeboxSeen), [jukeboxSeen]);
  useEffect(() => savePersistedState("audio", audioSettings), [audioSettings]);
  useEffect(() => savePersistedState("scene", sceneSettings), [sceneSettings]);
  useEffect(() => savePersistedState("sidebarOpen", sidebarOpen), [sidebarOpen]);
  useEffect(() => audio.applySettings(audioSettings), [audioSettings]);
  useAmbientSound();
  const still = useStill(sceneSettings.paused);
  const news = useStartNews(expected);

  const toggleJukebox = () => {
    audio.prime();
    setAudioSettings((prev) => ({ ...prev, music: !prev.music }));
    setJukeboxSeen(true);
  };

  return (
    <div className={sidebarOpen ? "harbour" : "harbour folded"}>
      <main>
        {TITLE}
        <Harbor
          snapshot={snapshot}
          docker={docker}
          expected={expected}
          recentEvents={recentEvents}
          selection={selection}
          onSelect={(key) => setSelection({ key })}
          sceneSettings={sceneSettings}
          musicOn={audioSettings.music && !muted}
          jukeboxSeen={jukeboxSeen}
          onToggleJukebox={toggleJukebox}
        />
        <div className="over-sky">
          {/* Only what the list does not say already: its head has the counts, and the details of a port have what starts it. */}
          {!sidebarOpen && <Tally snapshot={snapshot} docker={docker} expected={expected} />}
          {!(sidebarOpen && tab === "sockets") && <BerthBar snapshot={snapshot} expected={expected} selection={selection} />}
          <DockerNews events={recentEvents} />
        </div>
        <p className="unseen" role="status">{news}</p>
      </main>
      <Sidebar
        snapshot={snapshot}
        docker={docker}
        dockerEnabled={dockerEnabled}
        expected={expected}
        selection={selection}
        recentEvents={recentEvents}
        audioSettings={audioSettings}
        sceneSettings={sceneSettings}
        open={sidebarOpen}
        onToggleOpen={() => setSidebarOpen((v) => !v)}
        tab={tab}
        onTab={setTab}
        onShow={() => {
          setSidebarOpen(true);
          // The help lies above everything. The first one comes again, since nobody has read it.
          setShowTutorial(false);
        }}
        onAudioChange={setAudioSettings}
        onSceneChange={setSceneSettings}
        onSelect={(key) => setSelection({ key })}
      />
      {showTutorial && (
        <HelpDialog
          onClose={() => {
            setShowTutorial(false);
            savePersistedState("hasSeenTutorial", true);
          }}
        />
      )}
      <HarbourControls
        status={status}
        scanMs={snapshot?.scan_ms}
        still={still}
        remote={remote}
        docker={docker}
        dockerEnabled={dockerEnabled}
        muted={muted}
        onToggleMute={toggleMute}
        onHelp={() => setShowTutorial(true)}
      />
    </div>
  );
}
