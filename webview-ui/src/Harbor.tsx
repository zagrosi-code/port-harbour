import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStill } from "./appearance";
import { audio } from "./audio";
import { markNewBuildings } from "./harbor/cranes";
import { useCrtMode } from "./harbor/crtMode";
import { discover } from "./harbor/discoveries";
import { useDockerEvents } from "./harbor/dockerEvents";
import { hitAt } from "./harbor/hits";
import { createStillLayers } from "./harbor/layers";
import { getSmoothSky, getTimeOfDay } from "./harbor/daylight";
import { PIXEL_H, PIXEL_W } from "./harbor/palette";
import { type Point, usePointer } from "./harbor/pointer";
import { triggerPortMasterRomance } from "./harbor/portMaster";
import { drawScene } from "./harbor/renderer";
import { useRenderLoop } from "./harbor/renderLoop";
import { litBerth } from "./harbor/screen";
import { type Building, buildSkyline } from "./harbor/skyline";
import { drawScenicTooltip, drawTooltip } from "./harbor/tooltips";
import { recordPortTraffic } from "./harbor/traffic";
import type { ShipHit } from "./harbor/vessel";
import { type Area, useView } from "./harbor/view";
import { ZoomControls } from "./harbor/ZoomControls";
import {
  clientTotal,
  type Conn,
  connKey,
  type DockerContainer,
  type DockerEvent,
  type DockerImage,
  type DockerSnapshot,
  type SceneSettings,
  type Selection,
  type Snapshot
} from "./types";

/** What a harbour shows that opens without motion: every rare sight of the sea is up. */
const STILL_FRAME = 50;

interface Props {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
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
  recentEvents,
  selection,
  onSelect,
  sceneSettings,
  musicOn,
  jukeboxSeen,
  onToggleJukebox
}: Props) {
  const still = useStill(sceneSettings.paused);
  const listenConns = useMemo<Conn[]>(() => {
    if (!snapshot) return [];
    return snapshot.conns.filter((c) => c.state === "LISTEN");
  }, [snapshot]);

  // A port alone can refer to multiple owners, addresses or IP families.
  const total = useMemo(() => clientTotal(listenConns), [listenConns]);
  const clients = useMemo(() => new Map(
    listenConns.filter(c => c.clients !== undefined).map(c => [c, c.clients!])
  ), [listenConns]);

  useEffect(() => {
    recordPortTraffic(clients, still);
  }, [clients]);

  const buildings = useMemo<Building[]>(
    () => buildSkyline(listenConns, sceneSettings.theme),
    [listenConns, sceneSettings.theme]
  );

  const previousProcesses = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (snapshot) previousProcesses.current = markNewBuildings(buildings, previousProcesses.current);
  }, [snapshot, buildings]);

  const runningContainers = useMemo<DockerContainer[]>(
    () => docker?.containers.filter((c) => c.state === "running") ?? [],
    [docker]
  );
  const stoppedContainers = useMemo<DockerContainer[]>(
    () => docker?.containers.filter((c) => c.state !== "running") ?? [],
    [docker]
  );
  const images = useMemo<DockerImage[]>(
    () => docker?.images.slice(0, 12) ?? [],
    [docker]
  );

  const dockerNotice = useDockerEvents(recentEvents);

  const shipsRef = useRef<ShipHit[]>([]);
  const boatSpotlight = useRef(false);
  const chosenHere = useRef<string | null>(null);
  const view = useView();
  const select = (key: string | null) => {
    chosenHere.current = key;
    onSelect(key);
  };
  const { hover, dragging, wrapperHandlers, canvasHandlers } = usePointer(view, ({ x, y }) => {
    // Browsers keep audio silent until the first click.
    audio.prime();
    const { shipHit, scenic } = hitAt(shipsRef.current, x, y);
    if (shipHit) {
      boatSpotlight.current = true;
      select(shipHit.key);
      audio.playHorn(0.5);
    } else if (scenic?.key === "princess") {
      triggerPortMasterRomance();
    } else if (scenic?.key === "jukebox") {
      onToggleJukebox();
    } else {
      // A building selects the first port of its process, and leaves its vessel unlit.
      const building = buildings.find((b) =>
        !b.back && x >= b.x && x <= b.x + b.width && y >= b.topY && y <= b.baseY
      );
      boatSpotlight.current = false;
      select(building ? connKey(building.ports[0]) : null);
    }
  });

  // A listener chosen in the inspector has its vessel lit up and brought into view. A click here moves nothing.
  const selectedKey = selection.key;
  useEffect(() => {
    const elsewhere = selectedKey !== chosenHere.current;
    chosenHere.current = null;
    if (elsewhere) boatSpotlight.current = true;
    view.follow(elsewhere ? () => litBerth(selectedKey, shipsRef.current) : null);
  }, [selection]);

  const crtMode = useCrtMode();
  const [paintStillLayers] = useState(createStillLayers);
  const frameRef = useRef(still ? STILL_FRAME : 0);
  // `recentEvents` is left out below: the ticker catches up with the next snapshot.
  const draw = useCallback((ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => {
    if (!still) frameRef.current += 1;
    const tod = getTimeOfDay();
    const sky = getSmoothSky(still);
    shipsRef.current = drawScene(ctx, canvas, {
      buildings,
      listenConns,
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
      ...paintStillLayers(buildings, sky, tod, sceneSettings.theme)
    });
    view.keepUp();
    const point = hover();
    if (point) drawHover(ctx, canvas, shipsRef.current, point, snapshot?.ts, view.seen());
  }, [
    snapshot,
    buildings,
    listenConns,
    clients,
    total,
    runningContainers,
    stoppedContainers,
    images,
    selectedKey,
    sceneSettings,
    still,
    musicOn,
    jukeboxSeen
  ]);
  useRenderLoop(view.canvasRef, draw);

  return (
    <div
      ref={view.wrapperRef}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: "linear-gradient(to bottom, #0a0a2a 0%, #1a2a5c 38%, #214a5c 60%, #0a1a3c 100%)",
        imageRendering: "pixelated"
      }}
      {...wrapperHandlers}
    >
      <canvas
        ref={view.canvasRef}
        style={{
          imageRendering: "pixelated",
          cursor: dragging ? "grabbing" : "crosshair",
          display: "block",
          position: "absolute",
          left: `${view.panX}px`,
          top: `${view.panY}px`
        }}
        {...canvasHandlers}
      />
      <ZoomControls zoomBy={view.zoomBy} reset={view.reset} />
    </div>
  );
}

/** Says what is under the mouse. Scenery found this way is a discovery. */
function drawHover(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  ships: ShipHit[],
  { x, y }: Point,
  now?: number,
  seen?: Area
) {
  const { shipHit, scenic } = hitAt(ships, x, y);
  if (!shipHit && !scenic) return;
  ctx.save();
  ctx.scale(canvas.width / PIXEL_W, canvas.height / PIXEL_H);
  if (shipHit) drawTooltip(ctx, x, y, shipHit.conn, now, seen);
  else if (scenic) {
    drawScenicTooltip(ctx, x, y, scenic, seen);
    discover(scenic.key);
  }
  ctx.restore();
}
