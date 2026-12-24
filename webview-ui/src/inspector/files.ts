import type { AudioSettings, SceneSettings } from "../types";

export function exportSettings(scene: SceneSettings, audio: AudioSettings) {
  const blob = new Blob(
    [JSON.stringify({ scene, audio }, null, 2)],
    { type: "application/json" }
  );
  const url = URL.createObjectURL(blob);
  download(url, "port-harbour-settings.json");
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importSettings(
  apply: (scene: unknown, audio: unknown) => void
) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json";
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      const obj = JSON.parse(text);
      apply(obj.scene ?? null, obj.audio ?? null);
    } catch {
      /* ignore bad file */
    }
  };
  input.click();
}

export function saveScreenshot() {
  const scene = document.querySelector("canvas");
  if (scene) download(scene.toDataURL("image/png"), `port-harbour-${Date.now()}.png`);
}

function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}
