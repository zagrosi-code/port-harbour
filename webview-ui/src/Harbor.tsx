import { useCallback, useEffect, useRef, useState } from "react";
import type { ExpectedPort } from "../../src/expected";
import { useHoverColors, useStill } from "./appearance";
import { audio } from "./audio";
import { useCrtMode } from "./harbor/crtMode";
import { describe } from "./harbor/describe";
import { useDockerEvents } from "./harbor/dockerEvents";
import { allScenicHits, hitAt } from "./harbor/hits";
import { useKeyboard } from "./harbor/keyboard";
import { createStillLayers } from "./harbor/layers";
import { getSmoothSky, getTimeOfDay } from "./harbor/daylight";
import { PIXEL_W } from "./harbor/palette";
import { type Point, usePointer } from "./harbor/pointer";
import { triggerPortMasterRomance } from "./harbor/portMaster";
import { drawScene } from "./harbor/renderer";
import { useRenderLoop } from "./harbor/renderLoop";
import { litBerth } from "./harbor/screen";
import { SightList } from "./harbor/SightList";
import { useTown } from "./harbor/useTown";
import type { ShipHit } from "./harbor/vessel";
import { useView } from "./harbor/view";
import { ZOOM_CONTROLS_WIDTH, ZoomControls } from "./harbor/ZoomControls";
import {
  chosenAt,
  connKey,
  type DockerEvent,
  type DockerSnapshot,
  type SceneSettings,
  type Selection,
  type Snapshot
} from "./types";

/** What a harbour shows that opens without motion: a frame in which every rare sight of the sea can be pointed at. */
const STILL_FRAME = 129_650;

interface Props {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  expected: readonly ExpectedPort[];
  recentEvents: DockerEvent[];
  selection: Selection;
  onSelect: (key: string | null) => void;
  sceneSettings: SceneSettings;
  musicOn: boolean;
  jukeboxSeen: boolean;
  onToggleJukebox: () => void;
}

export function Harbor({
  snapshot,
  docker,
  expected,
  recentEvents,
  selection,
  onSelect,
  sceneSettings,
  musicOn,
  jukeboxSeen,
  onToggleJukebox
}: Props) {
  const still = useStill(sceneSettings.paused);
  const { listenConns, total, clients, published, reaches, buildings, runningContainers, stoppedContainers, images } =
    useTown({ snapshot, docker, theme: sceneSettings.theme, still });

  const dockerNotice = useDockerEvents(recentEvents);

  const shipsRef = useRef<ShipHit[]>([]);
  const boatSpotlight = useRef(false);
  const chosenHere = useRef<string | null>(null);
  const view = useView();
  const select = (key: string | null) => {
    chosenHere.current = key;
    onSelect(key);
  };
  /** What a click does on a berth, on a sight, or on the house behind this place. */
  const press = ({ x, y }: Point, { berth, scenery }: { berth?: string; scenery?: string }) => {
    // Browsers keep audio silent until the first click or key.
    audio.prime();
    if (berth) {
      boatSpotlight.current = true;
      select(berth);
      // Nobody is there to sound the horn of an empty one.
      if (shipsRef.current.find(({ key }) => key === berth)?.conn) audio.playHorn(0.5);
    } else if (scenery === "princess") {
      triggerPortMasterRomance();
    } else if (scenery === "jukebox") {
      onToggleJukebox();
    } else {
      const building = buildings.find((b) =>
        !b.back && x >= b.x && x <= b.x + b.width && y >= b.topY && y <= b.baseY
      );
      // A building selects the first port of its process, and leaves its vessel unlit.
      boatSpotlight.current = false;
      select(building ? connKey(building.ports[0]) : null);
    }
  };
  const pointer = usePointer(view, (point) => {
    const { shipHit, scenic } = hitAt(shipsRef.current, point.x, point.y);
    press(point, { berth: shipHit?.key, scenery: scenic?.key });
  });
  const { key: selectedKey } = chosenAt(selection.key, listenConns, expected);
  /** The same for whoever asks later, when somebody else may lie at the chosen berth. */
  const latestKey = useRef(selectedKey);
  useEffect(() => { latestKey.current = selectedKey; });
  const keyboard = useKeyboard(view, selection, selectedKey, {
    onReach: pointer.forget,
    onPress: ({ kind, key, area: { x, y, w, h } }) =>
      press({ x: x + w / 2, y: y + h / 2 }, kind === "Vessels" ? { berth: key } : { scenery: key })
  });

  // What is chosen in the inspector is lit up and brought into view. A click here moves nothing.
  useEffect(() => {
    const elsewhere = selection.key !== chosenHere.current;
    chosenHere.current = null;
    if (elsewhere) boatSpotlight.current = true;
    // The keyboard keeps in view what it is on.
    if (!keyboard.isHere()) view.follow(elsewhere ? () => litBerth(latestKey.current, shipsRef.current) : null);
  }, [selection]);

  const hoverColors = useHoverColors();
  const crtMode = useCrtMode();
  const [paintStillLayers] = useState(createStillLayers);
  const frameRef = useRef(still ? STILL_FRAME : 0);
  const draw = useCallback((ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, steps: number) => {
    if (!still) frameRef.current += steps;
    const tod = getTimeOfDay();
    const sky = getSmoothSky(still);
    const clear = view.seen(ZOOM_CONTROLS_WIDTH);
    shipsRef.current = drawScene(ctx, canvas, {
      buildings,
      listenConns,
      // Before the first scan nobody knows which of them are empty.
      expected: snapshot ? expected : [],
      published,
      clients,
      total,
      runningContainers,
      stoppedContainers,
      images,
      selectedKey,
      frame: frameRef.current,
      still,
      sky,
      theme: sceneSettings.theme,
      tod,
      tickerEvents: recentEvents,
      dockerNotice: dockerNotice.current,
      weather: sceneSettings.weather,
      heatMap: sceneSettings.heatMap,
      networkGraph: sceneSettings.networkGraph,
      boatSpotlight: boatSpotlight.current,
      crtMode: crtMode.current,
      musicOn,
      jukeboxSeen,
      colors: hoverColors,
      left: clear?.x ?? 0,
      room: clear?.w ?? PIXEL_W,
      ...paintStillLayers(buildings, sky, tod, sceneSettings.theme, still)
    }).map((hit) => ({ ...hit, reach: hit.conn && reaches.get(hit.conn) }));
    keyboard.see(shipsRef.current, allScenicHits(), snapshot?.ts);
    view.keepUp();
    describe(ctx, canvas, {
      ships: shipsRef.current,
      point: pointer.hover(),
      sight: keyboard.described(),
      now: snapshot?.ts,
      seen: view.seen,
      colors: hoverColors
    });
  }, [
    snapshot,
    expected,
    buildings,
    listenConns,
    published,
    reaches,
    clients,
    total,
    runningContainers,
    stoppedContainers,
    images,
    recentEvents,
    selectedKey,
    sceneSettings,
    still,
    hoverColors,
    musicOn,
    jukeboxSeen
  ]);
  useRenderLoop(view.canvasRef, draw, pointer.isMoving);

  return (
    <div
      ref={view.wrapperRef}
      style={{
        position: "absolute",
        inset: 0,
        // Nothing that takes the keyboard may scroll the picture.
        overflow: "clip",
        background: "linear-gradient(to bottom, #0a0a2a 0%, #1a2a5c 38%, #214a5c 60%, #0a1a3c 100%)",
        imageRendering: "pixelated"
      }}
      {...pointer.wrapperHandlers}
    >
      <canvas
        ref={view.canvasRef}
        aria-hidden="true"
        style={{
          imageRendering: "pixelated",
          cursor: pointer.dragging ? "grabbing" : "crosshair",
          display: "block",
          position: "absolute",
          left: `${view.panX}px`,
          top: `${view.panY}px`
        }}
        {...pointer.canvasHandlers}
      />
      {!view.isCovered && (
        <>
          <SightList {...keyboard.list} selectedKey={selectedKey} panX={view.panX} panY={view.panY} zoom={view.zoom} />
          <ZoomControls zoomBy={view.zoomBy} reset={view.reset} />
        </>
      )}
    </div>
  );
}
