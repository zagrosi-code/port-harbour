import { isStill } from "../appearance";
import { audio } from "../audio";
import { readAudioSettings, readSceneSettings } from "../settings";
import { THEME_NAMES, WEATHER_NAMES, type AudioChannel, type AudioSettings, type SceneSettings } from "../types";
import { vscode } from "../vscode";
import { NEON } from "./colors";
import { ChoiceRow, Section, ToggleRow, btnStyle } from "./controls";
import { exportSettings, importSettings, saveScreenshot } from "./files";

export function SettingsTab({
  sceneSettings,
  audioSettings,
  onSceneChange,
  onAudioChange
}: {
  sceneSettings: SceneSettings;
  audioSettings: AudioSettings;
  onSceneChange: (s: SceneSettings) => void;
  onAudioChange: (s: AudioSettings) => void;
}) {
  const toggleAudio = (channel: AudioChannel) => {
    audio.prime();
    onAudioChange({ ...audioSettings, [channel]: !audioSettings[channel] });
  };
  return (
    <>
      <Section title="WORLD" color={NEON.green}>
        <ChoiceRow
          label="theme"
          options={THEME_NAMES}
          value={sceneSettings.theme}
          onChange={(theme) => onSceneChange({ ...sceneSettings, theme })}
        />
        <ChoiceRow
          label="weather"
          options={WEATHER_NAMES}
          value={sceneSettings.weather}
          onChange={(weather) => onSceneChange({ ...sceneSettings, weather })}
        />
        <ToggleRow
          label="heat map"
          on={sceneSettings.heatMap}
          onChange={() =>
            onSceneChange({ ...sceneSettings, heatMap: !sceneSettings.heatMap })
          }
          color={NEON.red}
        />
        <ToggleRow
          label="network graph"
          on={sceneSettings.networkGraph}
          onChange={() =>
            onSceneChange({
              ...sceneSettings,
              networkGraph: !sceneSettings.networkGraph
            })
          }
          color={NEON.cyan}
        />
        <ToggleRow
          label="pause world"
          on={sceneSettings.paused}
          onChange={() =>
            onSceneChange({ ...sceneSettings, paused: !sceneSettings.paused })
          }
          color={NEON.yellow}
        />
        {isStill() && (
          <p style={{ color: NEON.dim, fontSize: 10, margin: "4px 0" }}>
            The world stands still, because your system or VS Code asks for less motion.
          </p>
        )}
        <button onClick={saveScreenshot} style={{ ...btnStyle(NEON.purple), width: "100%", marginTop: 4 }}>
          📸 SCREENSHOT
        </button>
      </Section>
      <Section title="AUDIO" color={NEON.yellow}>
        <ToggleRow label="ship horns" on={audioSettings.horn} onChange={() => toggleAudio("horn")} color={NEON.orange} />
        <ToggleRow label="birds" on={audioSettings.birds} onChange={() => toggleAudio("birds")} color={NEON.yellow} />
        <ToggleRow label="sea waves" on={audioSettings.waves} onChange={() => toggleAudio("waves")} color={NEON.cyan} />
        <ToggleRow label="retro music" on={audioSettings.music} onChange={() => toggleAudio("music")} color={NEON.pink} />
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
          <span style={{ color: NEON.dim, width: 50 }}>volume</span>
          <input
            type="range"
            aria-label="volume"
            min={0}
            max={1}
            step={0.05}
            value={audioSettings.master}
            onChange={(e) => {
              audio.prime();
              onAudioChange({ ...audioSettings, master: Number(e.target.value) });
            }}
            style={{ flex: 1 }}
          />
          <span style={{ color: NEON.text, width: 26, textAlign: "right" }}>
            {Math.round(audioSettings.master * 100)}
          </span>
        </div>
        <div style={{ color: NEON.dim, fontSize: 10, marginTop: 4 }}>
          click anything above to enable audio
        </div>
      </Section>
      <Section title="EXPECTED PORTS" color={NEON.cyan}>
        <p style={{ color: NEON.dim, fontSize: 10, margin: "0 0 6px" }}>
          Every port that this project expects has a berth, which is empty as long as nothing listens there.
        </p>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => vscode().postMessage({ type: "suggestPorts" })} style={btnStyle(NEON.cyan)}>SUGGEST…</button>
          <button onClick={() => vscode().postMessage({ type: "openExpected" })} style={btnStyle(NEON.cyan)}>OPEN SETTING</button>
        </div>
      </Section>
      <Section title="SCANNER" color={NEON.dim}>
        <button
          onClick={() => vscode().postMessage({ type: "restartScanner" })}
          style={{ ...btnStyle(NEON.cyan), width: "100%" }}
        >
          RESTART SCANNER
        </button>
      </Section>
      <Section title="PROFILE" color={NEON.purple}>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            onClick={() => exportSettings(sceneSettings, audioSettings)}
            style={{ ...btnStyle(NEON.purple), flex: 1 }}
          >
            EXPORT
          </button>
          <button
            onClick={() =>
              importSettings((s, a) => {
                if (s) onSceneChange(readSceneSettings(s, sceneSettings));
                if (a) onAudioChange(readAudioSettings(a, audioSettings));
              })
            }
            style={{ ...btnStyle(NEON.purple), flex: 1 }}
          >
            IMPORT
          </button>
        </div>
      </Section>
    </>
  );
}
