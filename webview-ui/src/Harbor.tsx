import { audio } from "./audio";
import { discover } from "./harbor/discoveries";
import {
  type Conn,
  connKey,
  type DockerContainer,
  type DockerEvent,
  type DockerImage,
  type DockerSnapshot,
  type SceneSettings,
  type Snapshot
} from "./types";
import {
  actionColor,
  type ActiveBubble,
  markNewBuildings,
  drawScene,
  drawScenicTooltip,
  drawTooltip,
  ensureBgCache,
  ensureBuildingsCache,
  queueSailAnim,
  recordPortTraffic,
  hitAt,
  triggerPortMasterRomance,
  truncate
} from "./harbor/renderer";
import { useEffect, useMemo, useRef, useState } from "react";
import { type ShipHit } from "./harbor/boats";
import { type Building, buildSkyline } from "./harbor/skyline";
import { getSmoothSky, getTimeOfDay, PIXEL_H, PIXEL_W, ZONE } from "./harbor/palette";

interface Props {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  recentEvents: DockerEvent[];
  selectedKey: string | null;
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
  selectedKey,
  onSelect,
  sceneSettings,
  musicOn,
  jukeboxSeen,
  onToggleJukebox
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const hitsRef = useRef<ShipHit[]>([]);
  const frameRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const bubblesRef = useRef<ActiveBubble[]>([]);
  const bgCacheRef = useRef<HTMLCanvasElement | null>(null);
  const bgKeyRef = useRef<string>("");
  const buildingsCacheRef = useRef<HTMLCanvasElement | null>(null);
  const buildingsKeyRef = useRef<string>("");
  const boatSpotlight = useRef(false);
  const crtMode = useRef(false);

  useEffect(() => {
    const sequence = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
    const keys: string[] = [];
    const onKey = (event: KeyboardEvent) => {
      keys.push(event.key);
      if (keys.length > sequence.length) keys.shift();
      if (sequence.every((key, i) => key === keys[i])) {
        crtMode.current = !crtMode.current;
        keys.length = 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false
  });

  const listenConns = useMemo<Conn[]>(() => {
    if (!snapshot) return [];
    return snapshot.conns.filter((c) => c.state === "LISTEN");
  }, [snapshot]);

  const establishedByPort = useMemo<Map<number, number>>(() => {
    const m = new Map<number, number>();
    if (!snapshot) return m;
    for (const c of snapshot.conns) {
      if (c.state !== "ESTABLISHED") continue;
      m.set(c.port, (m.get(c.port) ?? 0) + 1);
    }
    return m;
  }, [snapshot]);

  useEffect(() => {
    recordPortTraffic(listenConns, establishedByPort);
  }, [listenConns, establishedByPort]);

  const buildings = useMemo<Building[]>(
    () => buildSkyline(listenConns, sceneSettings.theme),
    [listenConns, sceneSettings.theme]
  );

  // Only the geometry and facade influence the building layer. Reuse it while
  // fresh socket objects arrive for otherwise identical buildings.
  const facadeKey = useMemo(() => JSON.stringify(buildings.map((b) =>
    [b.x, b.width, b.height, b.process, b.isCathedralAnchor]
  )), [buildings]);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const ro = new ResizeObserver(() => fit(canvas, wrapper));
    ro.observe(wrapper);
    fit(canvas, wrapper);
    return () => ro.disconnect();
  }, [zoom]);

  useEffect(() => {
    const latest = recentEvents[0];
    if (!latest) return;
    bubblesRef.current = [
      {
        text: `${latest.action.toUpperCase()} ${truncate(latest.name || latest.image || latest.id, 36)}`,
        expires: performance.now() + 2400,
        x: 0,
        y: 0,
        color: actionColor(latest.action)
      }
    ];
    // Sail-in / sail-out animation per docker event.
    if (latest.action === "start" || latest.action === "create") {
      queueSailAnim({
        id: latest.id || String(performance.now()),
        kind: "in",
        startT: performance.now(),
        duration: 5500,
        startX: -20,
        endX: PIXEL_W - 100,
        y: ZONE.waterTop + 30,
        hull: "#00f5ff",
        label: latest.name || latest.image || latest.id
      });
    } else if (
      latest.action === "die" ||
      latest.action === "stop" ||
      latest.action === "kill"
    ) {
      queueSailAnim({
        id: latest.id || String(performance.now()),
        kind: "out",
        startT: performance.now(),
        duration: 5500,
        startX: PIXEL_W - 100,
        endX: PIXEL_W + 30,
        y: ZONE.waterTop + 30,
        hull: "#5a3a78",
        label: latest.name || latest.image || latest.id
      });
    }
  }, [recentEvents]);

  const hoverRef = useRef({ px: -1, py: -1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let lastFrameTime = 0;
    const targetMs = 1000 / 30; // 30 FPS cap

    const loop = () => {
      const nowFrame = performance.now();
      // Skip frame if too soon OR tab hidden (saves battery + thermals).
      if (
        document.hidden ||
        nowFrame - lastFrameTime < targetMs
      ) {
        rafRef.current = requestAnimationFrame(loop);
        return;
      }
      lastFrameTime = nowFrame;
      if (!sceneSettings.paused) frameRef.current += 1;
      const now = nowFrame;
      bubblesRef.current = bubblesRef.current.filter((b) => b.expires > now);
      const tod = getTimeOfDay();
      const sky = getSmoothSky();
      // The sky interpolates each minute before a day/night transition.
      const bgKey = `${tod}|${sky.skyHigh}|${sceneSettings.theme}`;
      if (bgKey !== bgKeyRef.current) {
        ensureBgCache(bgCacheRef, sky, sceneSettings.theme);
        bgKeyRef.current = bgKey;
      }
      const bldKey = `${bgKey}|${facadeKey}`;
      if (bldKey !== buildingsKeyRef.current) {
        ensureBuildingsCache(buildingsCacheRef, buildings, sky, sceneSettings.theme);
        buildingsKeyRef.current = bldKey;
      }
      hitsRef.current = drawScene(ctx, canvas, {
        buildings,
        listenConns,
        establishedByPort,
        runningContainers,
        stoppedContainers,
        images,
        bubbles: bubblesRef.current,
        selectedKey,
        frame: frameRef.current,
        sky,
        theme: sceneSettings.theme,
        tod,
        tickerEvents: recentEvents,
        weather: sceneSettings.weather,
        heatMap: sceneSettings.heatMap,
        networkGraph: sceneSettings.networkGraph,
        boatSpotlight: boatSpotlight.current,
        crtMode: crtMode.current,
        musicOn,
        jukeboxSeen,
        bgCache: bgCacheRef.current,
        buildingsCache: buildingsCacheRef.current
      });
      // Update hover hit + draw tooltip on top.
      const h = hoverRef.current;
      if (h.px >= 0) {
        const { shipHit, scenic } = hitAt(hitsRef.current, h.px, h.py);
        if (shipHit || scenic) {
          const sx = canvas.width / PIXEL_W;
          const sy = canvas.height / PIXEL_H;
          ctx.save();
          ctx.scale(sx, sy);
          if (shipHit) drawTooltip(ctx, h.px, h.py, shipHit.conn);
          else if (scenic) {
            drawScenicTooltip(ctx, h.px, h.py, scenic);
            // Record easter-egg discoveries for achievements.
            discover(scenic.key);
          }
          ctx.restore();
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [
    buildings,
    facadeKey,
    listenConns,
    establishedByPort,
    runningContainers,
    stoppedContainers,
    images,
    selectedKey,
    sceneSettings,
    musicOn,
    jukeboxSeen
  ]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Prime audio on every canvas click (browsers gate Web Audio until user gesture).
    audio.prime();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = PIXEL_W / rect.width;
    const scaleY = PIXEL_H / rect.height;
    const px = (e.clientX - rect.left) * scaleX;
    const py = (e.clientY - rect.top) * scaleY;
    // First check boats (highest priority).
    const { shipHit, scenic } = hitAt(hitsRef.current, px, py);
    if (shipHit) {
      boatSpotlight.current = true;
      onSelect(shipHit.key);
      audio.playHorn(0.5);
      return;
    }
    if (scenic && scenic.key === "princess") {
      triggerPortMasterRomance();
      return;
    }
    if (scenic && scenic.key === "jukebox") {
      onToggleJukebox();
      return;
    }
    // Then check building click → select that process's first conn (no spotlight).
    for (const b of buildings) {
      if (b.back) continue;
      if (px >= b.x && px <= b.x + b.width && py >= b.topY && py <= b.baseY) {
        const conn = b.ports[0];
        if (conn) {
          boatSpotlight.current = false;
          onSelect(connKey(conn));
          return;
        }
      }
    }
    boatSpotlight.current = false;
    onSelect(null);
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = PIXEL_W / rect.width;
    const scaleY = PIXEL_H / rect.height;
    hoverRef.current.px = (e.clientX - rect.left) * scaleX;
    hoverRef.current.py = (e.clientY - rect.top) * scaleY;
  };

  const onMouseLeave = () => {
    hoverRef.current.px = -1;
    hoverRef.current.py = -1;
  };

  function fit(canvas: HTMLCanvasElement, wrapper: HTMLDivElement) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ratio = PIXEL_W / PIXEL_H;
    const wrapH = wrapper.clientHeight;
    // Uniform zoom: scale BOTH axes from base "fills wrapper vertically"
    const baseH = wrapH;
    const dispH = baseH * zoom;
    const dispW = dispH * ratio;
    canvas.style.width = `${dispW}px`;
    canvas.style.height = `${dispH}px`;
    canvas.width = Math.floor(dispW * dpr);
    canvas.height = Math.floor(dispH * dpr);
  }

  return (
    <div
      ref={wrapperRef}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: "linear-gradient(to bottom, #0a0a2a 0%, #1a2a5c 38%, #214a5c 60%, #0a1a3c 100%)",
        imageRendering: "pixelated"
      }}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        dragRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          startPanX: panX,
          startPanY: panY,
          moved: false
        };
      }}
      onMouseUp={() => {
        dragRef.current.active = false;
      }}
      onMouseMoveCapture={(e: React.MouseEvent<HTMLDivElement>) => {
        if (dragRef.current.active) {
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
          if (dragRef.current.moved) {
            const wrap = wrapperRef.current;
            const c = canvasRef.current;
            if (wrap && c) {
              const wrapW = wrap.clientWidth;
              const wrapH = wrap.clientHeight;
              const cw = c.clientWidth;
              const ch = c.clientHeight;
              const minPanX = Math.min(0, wrapW - cw);
              const minPanY = Math.min(0, wrapH - ch);
              // Center when canvas smaller than wrapper
              const targetPanX =
                cw <= wrapW
                  ? Math.floor((wrapW - cw) / 2)
                  : Math.max(minPanX, Math.min(0, dragRef.current.startPanX + dx));
              const targetPanY =
                ch <= wrapH
                  ? Math.floor((wrapH - ch) / 2)
                  : Math.max(minPanY, Math.min(0, dragRef.current.startPanY + dy));
              setPanX(targetPanX);
              setPanY(targetPanY);
            }
          }
        }
        onMouseMove(e as unknown as React.MouseEvent<HTMLCanvasElement>);
      }}
    >
      <canvas
        ref={canvasRef}
        onClick={(e) => {
          if (dragRef.current.moved) {
            dragRef.current.moved = false;
            return;
          }
          onClick(e);
        }}
        onMouseLeave={onMouseLeave}
        style={{
          imageRendering: "pixelated",
          cursor: dragRef.current.active ? "grabbing" : "crosshair",
          display: "block",
          position: "absolute",
          left: `${panX}px`,
          top: `${panY}px`
        }}
      />
      {/* Zoom controls */}
      <div
        style={{
          position: "absolute",
          right: 8,
          top: 8,
          display: "flex",
          gap: 4,
          background: "rgba(20,12,40,0.7)",
          border: "1px solid #2a1452",
          padding: 4,
          borderRadius: 2,
          zIndex: 5
        }}
      >
        <button
          onClick={() => setZoom((z: number) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
          style={zoomBtn}
        >
          −
        </button>
        <button
          onClick={() => {
            setZoom(1);
            setPanX(0);
          }}
          style={zoomBtn}
        >
          ⟲
        </button>
        <button
          onClick={() => setZoom((z: number) => Math.min(3, +(z + 0.25).toFixed(2)))}
          style={zoomBtn}
        >
          +
        </button>
      </div>
    </div>
  );
}

const zoomBtn: React.CSSProperties = {
  background: "transparent",
  border: "1px solid #ff00aa",
  color: "#ff00aa",
  width: 22,
  height: 22,
  fontSize: 14,
  cursor: "pointer",
  fontFamily: "inherit",
  padding: 0
};
