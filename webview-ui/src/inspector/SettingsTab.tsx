import { isStill } from "../appearance";
import { audio } from "../audio";
import { readAudioSettings, readSceneSettings } from "../settings";
import { THEME_NAMES, WEATHER_NAMES, type AudioChannel, type AudioSettings, type SceneSettings } from "../types";
import { vscode } from "../vscode";
import { ChoiceRow, Section, ToggleRow } from "./controls";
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
  const toggleScene = (setting: "heatMap" | "networkGraph" | "paused") => onSceneChange({ ...sceneSettings, [setting]: !sceneSettings[setting] });
  const volume = Math.round(audioSettings.master * 100);
  return (
    <>
      <Section title="Expected ports">
        <p className="fine-print">Every port that this project expects has a berth, which is empty as long as nothing listens there.</p>
        <div className="row-actions">
          <button onClick={() => vscode().postMessage({ type: "suggestPorts" })}>Suggest ports…</button>
          <button onClick={() => vscode().postMessage({ type: "openExpected" })}>Open setting</button>
        </div>
      </Section>
      <Section title="World">
        <ChoiceRow
          label="Theme"
          options={THEME_NAMES}
          value={sceneSettings.theme}
          onChange={(theme) => onSceneChange({ ...sceneSettings, theme })}
        />
        <ChoiceRow
          label="Weather"
          options={WEATHER_NAMES}
          value={sceneSettings.weather}
          onChange={(weather) => onSceneChange({ ...sceneSettings, weather })}
        />
        <ToggleRow label="Heat map" on={sceneSettings.heatMap} onChange={() => toggleScene("heatMap")} />
        <ToggleRow label="Network graph" on={sceneSettings.networkGraph} onChange={() => toggleScene("networkGraph")} />
        <ToggleRow label="Pause world" on={sceneSettings.paused} onChange={() => toggleScene("paused")} />
        {isStill() && <p className="fine-print">The world stands still, because your system or VS Code asks for less motion.</p>}
        <div className="row-actions"><button onClick={saveScreenshot}>Save screenshot</button></div>
      </Section>
      <Section title="Sound">
        <ToggleRow label="Ship horns" on={audioSettings.horn} onChange={() => toggleAudio("horn")} />
        <ToggleRow label="Birds" on={audioSettings.birds} onChange={() => toggleAudio("birds")} />
        <ToggleRow label="Sea waves" on={audioSettings.waves} onChange={() => toggleAudio("waves")} />
        <ToggleRow label="Retro music" on={audioSettings.music} onChange={() => toggleAudio("music")} />
        <label className="volume">
          <span>Volume</span>
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.05}
            value={audioSettings.master}
            aria-valuetext={`${volume}%`}
            onChange={(e) => {
              audio.prime();
              onAudioChange({ ...audioSettings, master: Number(e.target.value) });
            }}
          />
          <span aria-hidden="true">{volume}</span>
        </label>
        <p className="fine-print">Sound begins with your first click here.</p>
      </Section>
      <Section title="Scanner">
        <div className="row-actions"><button onClick={() => vscode().postMessage({ type: "restartScanner" })}>Restart scanner</button></div>
      </Section>
      <Section title="These settings">
        <div className="row-actions">
          <button onClick={() => exportSettings(sceneSettings, audioSettings)}>Export…</button>
          <button
            onClick={() =>
              importSettings((s, a) => {
                if (s) onSceneChange(readSceneSettings(s, sceneSettings));
                if (a) onAudioChange(readAudioSettings(a, audioSettings));
              })
            }
          >
            Import…
          </button>
        </div>
      </Section>
    </>
  );
}
