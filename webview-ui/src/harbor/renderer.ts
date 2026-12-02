import { drawBuilding } from "./buildings";
import {
  darken,
  drawPixelText,
  mixColor,
  PALETTE,
  parseColor,
  PIXEL_H,
  PIXEL_W,
  pixelTextWidth,
  type SkyPalette,
  strHash,
  type TimeOfDay,
  ZONE
} from "./palette";
import {
  type Conn,
  type DockerContainer,
  type DockerEvent,
  type DockerImage,
  type ThemeKind
} from "../types";
import { type Building } from "./skyline";
import { drawBoats, type ShipHit } from "./boats";
import {
  drawAurora,
  drawClouds,
  drawDistantSkyline,
  drawHills,
  drawShootingStars,
  drawSky,
  drawStarsOverlay,
  drawSun,
  drawWeather
} from "./sky";
import {
  drawBuoys,
  drawDebris,
  drawDolphinPod,
  drawFishJumps,
  drawImagesOnHorizon,
  drawJellyfish,
  drawMoonShimmer,
  drawRainPuddles,
  drawSeagulls,
  drawWaterAndReflection
} from "./water";

interface ScenicHit {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  lines: string[];
}

export function hitAt(ships: ShipHit[], x: number, y: number) {
  const contains = (hit: ShipHit | ScenicHit) =>
    x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h;
  const shipHit = ships.find(contains);
  if (shipHit) return { shipHit };
  // The most recently drawn scenic sprite is on top of overlapping scenery.
  for (let i = scenicHits.length - 1; i >= 0; i--) {
    if (contains(scenicHits[i])) return { scenic: scenicHits[i] };
  }
  return {};
}

let scenicHits: ScenicHit[] = [];

const portHistory = new Map<number, number[]>();

const HISTORY_LEN = 30;

const constructionEffects: { proc: string; startT: number }[] = [];

export function markNewBuildings(buildings: Building[], previous: ReadonlySet<string> | null) {
  const processes = new Set(buildings.filter((b) => !b.back).map((b) => b.process));
  if (previous) {
    for (const proc of processes) {
      if (!previous.has(proc)) constructionEffects.push({ proc, startT: performance.now() });
    }
  }
  return processes;
}

type MasterPhase =
  | "idle"
  | "to_door"
  | "in_door"
  | "from_door"
  | "to_path"
  | "throw"
  | "kiss"
  | "fainted"
  | "rising"
  | "returning";

const portMaster: { phase: MasterPhase; phaseStart: number } = {
  phase: "idle",
  phaseStart: 0
};

export function triggerPortMasterRomance() {
  if (portMaster.phase !== "idle") return;
  portMaster.phase = "to_door";
  portMaster.phaseStart = performance.now();
}

export function recordPortTraffic(listeners: Conn[], counts: ReadonlyMap<number, number>) {
  const ports = new Set(listeners.map((conn) => conn.port));
  for (const port of portHistory.keys()) {
    if (!ports.has(port)) portHistory.delete(port);
  }
  for (const port of ports) {
    const samples = portHistory.get(port) ?? [];
    samples.push(counts.get(port) ?? 0);
    if (samples.length > HISTORY_LEN) samples.shift();
    portHistory.set(port, samples);
  }
}

interface SailAnim {
  id: string;
  kind: "in" | "out";
  startT: number;
  duration: number;
  startX: number;
  endX: number;
  y: number;
  hull: string;
  label: string;
}

const sailAnims: SailAnim[] = [];

export function queueSailAnim(a: SailAnim) {
  sailAnims.push(a);
}

export interface ActiveBubble {
  text: string;
  expires: number;
  x: number;
  y: number;
  color: string;
}

interface SceneState {
  buildings: Building[];
  listenConns: Conn[];
  establishedByPort: Map<number, number>;
  runningContainers: DockerContainer[];
  stoppedContainers: DockerContainer[];
  images: DockerImage[];
  bubbles: ActiveBubble[];
  selectedKey: string | null;
  frame: number;
  sky: SkyPalette;
  theme: ThemeKind;
  tod: TimeOfDay;
  tickerEvents: DockerEvent[];
  weather: import("../types").WeatherKind;
  heatMap: boolean;
  networkGraph: boolean;
  boatSpotlight: boolean;
  crtMode: boolean;
  musicOn: boolean;
  jukeboxSeen: boolean;
  bgCache?: HTMLCanvasElement | null;
  buildingsCache?: HTMLCanvasElement | null;
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  s: SceneState
): ShipHit[] {
  const w = canvas.width;
  const h = canvas.height;
  const sx = w / PIXEL_W;
  const sy = h / PIXEL_H;

  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.scale(sx, sy);

  scenicHits = [];
  const front = s.buildings.filter((b) => !b.back);
  // Blit cached background (sky + hills + fog + distant skyline)
  if (s.bgCache) {
    ctx.drawImage(s.bgCache, 0, 0, PIXEL_W, PIXEL_H);
  } else {
    drawSky(ctx, s.frame, s.sky, s.tod);
    drawHills(ctx, s.sky);
    drawAtmosphericFog(ctx, s.sky);
    drawDistantSkyline(ctx, s.theme);
  }
  // Animated stars overlay (cheap, but cache doesn't have twinkle)
  drawStarsOverlay(ctx, s.frame, s.sky);
  drawClouds(ctx, s.frame, s.sky);
  // Blit cached buildings
  if (s.buildingsCache) {
    ctx.drawImage(s.buildingsCache, 0, 0, PIXEL_W, PIXEL_H);
  } else {
    const back = s.buildings.filter((b) => b.back);
    for (const b of back) drawBuilding(ctx, b, s.sky, s.theme);
    for (const b of front) drawBuilding(ctx, b, s.sky, s.theme);
  }
  drawBackChimneySmoke(ctx, s.buildings.filter((b) => b.back), s.frame);
  drawBridge(ctx, front, s.sky);
  drawChimneySmoke(ctx, front, s.frame);
  registerMikaelaHit(front);
  registerBuildingHits(front, s.establishedByPort);
  drawConstructionCranes(ctx, front);
  drawPortMaster(ctx, front, s.frame);
  drawKurdishFlag(ctx, s.frame);
  drawMailman(ctx, s.frame);
  drawSeaSerpent(ctx, s.frame);
  drawSpottyTheCat(ctx, front, s.frame);
  drawPalazzo(ctx, s.runningContainers, s.stoppedContainers, s.frame, s.sky);
  drawSeawall(ctx, s.tod);
  drawArchesInSeawall(ctx, s.sky);
  drawStoneSteps(ctx, front);
  drawLampPosts(ctx, s.tod, s.frame, s.theme);
  drawWaterAndReflection(ctx, front, s.frame, s.sky, s.tod);
  drawLighthouse(ctx, s.frame, s.tod);
  drawImagesOnHorizon(ctx, s.images, s.frame);

  drawMessageInBottle(ctx, s.frame);
  drawSailAnims(ctx);
  const hits = drawBoats(ctx, front, s.establishedByPort, s.selectedKey, s.frame, s.tod);
  drawWorkersOnSeawall(ctx, s.frame, front.length);
  drawDollyTheDog(ctx, s.frame);
  drawSeagulls(ctx, s.frame);
  drawBuoys(ctx, s.frame);
  drawDebris(ctx, s.frame);
  drawJellyfish(ctx, s.frame, s.tod);
  drawFishJumps(ctx, s.frame);
  drawDolphinPod(ctx, s.frame);
  drawTreasureChest(ctx, s.frame);
  drawCrabs(ctx, s.frame);
  drawMoonShimmer(ctx, s.sky, s.frame);
  drawRainPuddles(ctx, s.weather, s.frame);
  drawUmbrellas(ctx, s.weather, s.frame);
  drawSailorsUnloading(ctx, front, s.frame);
  drawTigger(ctx, front, s.frame);
  drawOwlInBelfry(ctx, front, s.frame, s.tod);
  drawBatAtNight(ctx, s.frame, s.tod);
  drawJukebox(ctx, s.frame, s.musicOn, s.jukeboxSeen);
  drawSmudgeTheCat(ctx, front, s.frame);
  drawSubmarinePeriscope(ctx, s.frame);
  drawBuntingOnBridge(ctx, front);
  drawOldManAndPigeons(ctx, s.frame);
  drawLoversOnBridge(ctx, front, s.frame, s.tod);
  drawChildren(ctx, s.frame);
  drawWhaleSpout(ctx, s.frame);
  drawMermaid(ctx, s.frame, s.tod);
  drawShootingStars(ctx, s.frame, s.tod);
  drawAurora(ctx, s.frame, s.tod);
  drawUFO(ctx, s.frame);
  drawHolidayDecor(ctx, s.frame);
  drawWeather(ctx, s.frame, s.weather, s.sky);
  drawHeatShimmerOnPalazzo(ctx, s.runningContainers.length, s.frame);
  drawHeatMap(ctx, s.heatMap, s.establishedByPort, s.buildings, s.frame);
  drawNetworkGraph(ctx, s.networkGraph, hits, s.establishedByPort, s.frame);
  drawSparklineAboveSelected(ctx, s.selectedKey, hits);
  drawPirateFlagDay13(ctx, front);
  drawFireworksNYE(ctx, s.frame);
  if (s.boatSpotlight) drawSelectedSpotlight(ctx, s.selectedKey, hits);
  drawVignette(ctx);
  if (s.crtMode) drawCRTOverlay(ctx);
  drawMiniMap(ctx, s.buildings, hits, s.runningContainers.length);
  drawTicker(ctx, s.tickerEvents);
  drawBubbles(ctx, s.bubbles);
  drawHud(ctx, s.listenConns.length, totalEstab(s.establishedByPort), s.runningContainers.length);

  ctx.restore();
  return hits;
}

function totalEstab(m: Map<number, number>): number {
  let t = 0;
  for (const v of m.values()) t += v;
  return t;
}

export function ensureBgCache(
  ref: React.MutableRefObject<HTMLCanvasElement | null>,
  sky: SkyPalette,
  theme: ThemeKind
) {
  if (!ref.current) {
    ref.current = document.createElement("canvas");
    ref.current.width = PIXEL_W;
    ref.current.height = PIXEL_H;
  }
  const c = ref.current.getContext("2d");
  if (!c) return;
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, PIXEL_W, PIXEL_H);
  // Sky gradient only (no twinkling stars - those overlay at runtime)
  const grad = c.createLinearGradient(0, 0, 0, ZONE.skyHeight);
  grad.addColorStop(0, sky.skyHigh);
  grad.addColorStop(1, sky.skyLow);
  c.fillStyle = grad;
  c.fillRect(0, 0, PIXEL_W, ZONE.skyHeight);
  // Sun / moon
  drawSun(c, sky);
  // Hills + fog + skyline
  drawHills(c, sky);
  drawAtmosphericFog(c, sky);
  drawDistantSkyline(c, theme);
}

export function ensureBuildingsCache(
  ref: React.MutableRefObject<HTMLCanvasElement | null>,
  buildings: Building[],
  sky: SkyPalette,
  theme: ThemeKind
) {
  if (!ref.current) {
    ref.current = document.createElement("canvas");
    ref.current.width = PIXEL_W;
    ref.current.height = PIXEL_H;
  }
  const c = ref.current.getContext("2d");
  if (!c) return;
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, PIXEL_W, PIXEL_H);
  const back = buildings.filter((b) => b.back);
  const front = buildings.filter((b) => !b.back);
  for (const b of back) drawBuilding(c, b, sky, theme);
  for (const b of front) drawBuilding(c, b, sky, theme);
}

function drawKurdishFlag(ctx: CanvasRenderingContext2D, frame: number) {
  // Kurdish flag pole behind buildings
  drawPoleFlag(ctx, frame, 200, [
    { color: "#e25c66", h: 2 },
    { color: "#f0f0f0", h: 3 },
    { color: "#5fa371", h: 2 }
  ], "kurd");
  // Bulgarian flag pole, also behind buildings, different position
  drawPoleFlag(ctx, frame + 47, 380, [
    { color: "#f0f0f0", h: 2 },
    { color: "#5fa371", h: 3 },
    { color: "#e25c66", h: 2 }
  ], "bg");
}

function drawPoleFlag(
  ctx: CanvasRenderingContext2D,
  frame: number,
  px: number,
  stripes: { color: string; h: number }[],
  kind: "kurd" | "bg"
) {
  const baseY = ZONE.seawallTop - 2;
  const topY = baseY - 60;
  // Pole
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(px, topY, 1, baseY - topY);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(px, topY - 1, 1, 1);
  // Flag
  const flap = Math.sin(frame * 0.1) * 0.5 + 0.5;
  const fw = 10 + Math.round(flap * 2);
  const fx = px + 1;
  let fy = topY;
  for (const stripe of stripes) {
    ctx.fillStyle = stripe.color;
    ctx.fillRect(fx, fy, fw, stripe.h);
    fy += stripe.h;
  }
  // Kurdish: sun in middle stripe
  if (kind === "kurd") {
    const sx = fx + Math.floor(fw / 2) - 1;
    const sy = topY + 3;
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(sx, sy - 1, 2, 1);
    ctx.fillRect(sx - 1, sy, 4, 1);
    ctx.fillRect(sx, sy + 1, 2, 1);
  }
}

function drawPortMaster(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (!cathedral) return;
  // Stop short of directly under cathedral so bouquet visibly arcs across.
  const pathX = cathedral.x + Math.floor(cathedral.width / 2) + 40;
  // Pick a building to enter (3rd front, not cathedral, not too far)
  const doorBldg = front.find((b) => !b.isCathedralAnchor) ?? front[0];
  const doorX = doorBldg.x + Math.floor(doorBldg.width / 2);
  const postX = 90; // his usual post (near lighthouse area)
  const y = ZONE.seawallTop;
  const now = performance.now();
  const t = now - portMaster.phaseStart;

  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  const advance = (next: MasterPhase) => {
    portMaster.phase = next;
    portMaster.phaseStart = now;
  };

  let x = postX;
  let bouquet = false;
  let fainted = false;
  let facingRight = true;
  let hidden = false;

  switch (portMaster.phase) {
    case "idle":
      x = postX;
      break;
    case "to_door": {
      const d = 2800;
      const f = Math.min(1, t / d);
      x = lerp(postX, doorX, f);
      facingRight = doorX > postX;
      if (f >= 1) advance("in_door");
      break;
    }
    case "in_door":
      x = doorX;
      hidden = true;
      if (t > 1400) advance("from_door");
      break;
    case "from_door":
      x = doorX;
      bouquet = true;
      facingRight = pathX > doorX;
      if (t > 600) advance("to_path");
      break;
    case "to_path": {
      const d = 2800;
      const f = Math.min(1, t / d);
      x = lerp(doorX, pathX, f);
      bouquet = true;
      facingRight = pathX > doorX;
      if (f >= 1) advance("throw");
      break;
    }
    case "throw": {
      x = pathX;
      bouquet = false; // released
      drawBouquetArc(ctx, pathX, y, cathedral, t);
      if (t > 1400) advance("kiss");
      break;
    }
    case "kiss":
      x = pathX;
      drawHeartFall(ctx, pathX, y, cathedral, t);
      if (t > 2200) advance("fainted");
      break;
    case "fainted":
      x = pathX;
      fainted = true;
      // Floating "♥" above fainted master
      if ((frame >> 3) % 2 === 0) {
        ctx.fillStyle = "#e25c66";
        ctx.fillRect(x - 1, y - 8, 1, 1);
        ctx.fillRect(x + 2, y - 8, 1, 1);
        ctx.fillRect(x, y - 9, 3, 1);
        ctx.fillRect(x, y - 7, 1, 1);
        ctx.fillRect(x + 2, y - 7, 1, 1);
        ctx.fillRect(x + 1, y - 6, 1, 1);
      }
      if (t > 2200) advance("rising");
      break;
    case "rising":
      x = pathX;
      // partial stand
      fainted = t < 400;
      if (t > 900) advance("returning");
      break;
    case "returning": {
      const d = 3600;
      const f = Math.min(1, t / d);
      x = lerp(pathX, postX, f);
      facingRight = postX > pathX;
      if (f >= 1) advance("idle");
      break;
    }
  }

  if (!hidden) drawMasterSprite(ctx, Math.floor(x), y, frame, bouquet, fainted, facingRight);
}

function drawMasterSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  bouquet: boolean,
  fainted: boolean,
  facingRight: boolean
) {
  if (fainted) {
    // Lying down (horizontal)
    ctx.fillStyle = "#1a3a78"; // coat
    ctx.fillRect(x - 2, y - 1, 5, 1);
    ctx.fillStyle = "#e2b692"; // skin (head)
    ctx.fillRect(facingRight ? x + 3 : x - 3, y - 1, 1, 1);
    // Hat fell off
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(x - 1, y, 2, 1);
    // Stars (dazed)
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(x, y - 4, 1, 1);
    ctx.fillRect(x + 2, y - 5, 1, 1);
    return;
  }
  const bob = Math.floor(frame / 5) % 2;
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 1, y - 1, 1, 1);
  } else {
    ctx.fillRect(x, y - 1, 1, 1);
    ctx.fillRect(x + 1, y, 1, 1);
  }
  // Coat (navy blue, gold-trimmed = master uniform)
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(x, y - 5 - bob, 2, 3);
  // Gold trim
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x, y - 4 - bob, 1, 1);
  ctx.fillRect(x + 1, y - 3 - bob, 1, 1);
  // Head
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 7 - bob, 2, 2);
  // Captain's hat (bicorne style)
  ctx.fillStyle = "#1a1a3c";
  ctx.fillRect(x - 1, y - 8 - bob, 4, 1);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x, y - 9 - bob, 2, 1);
  // Bouquet held forward
  if (bouquet) {
    const bx = facingRight ? x + 2 : x - 2;
    ctx.fillStyle = "#5fa371";
    ctx.fillRect(bx, y - 4 - bob, 1, 2);
    // Flowers
    ctx.fillStyle = "#e25c66";
    ctx.fillRect(bx - 1, y - 6 - bob, 1, 1);
    ctx.fillRect(bx + 1, y - 6 - bob, 1, 1);
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(bx, y - 7 - bob, 1, 1);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(bx + 1, y - 5 - bob, 1, 1);
  }
}

function drawBouquetArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cathedral: Building,
  t: number
) {
  const targetX = cathedral.x + Math.floor(cathedral.width / 2);
  const targetY = cathedral.topY - 4 - 40 + 25;
  const T = 1400;
  const k = Math.min(1, t / T);
  const arcX = x + (targetX - x) * k;
  const arcY = (y - 7) + (targetY - (y - 7)) * k - Math.sin(k * Math.PI) * 16;
  // Spinning bouquet: rotate flower colors via phase
  const spin = Math.floor(t / 60) % 4;
  const ax = Math.floor(arcX);
  const ay = Math.floor(arcY);
  ctx.fillStyle = "#5fa371";
  ctx.fillRect(ax, ay, 1, 2);
  const colors = ["#e25c66", "#ffde3c", "#ffffff", "#b464ff"];
  // Petals positioned by spin phase
  const positions = [
    [-1, -2], [1, -2], [0, -3], [-1, -1], [1, -1], [0, -4]
  ];
  for (let i = 0; i < positions.length; i++) {
    const [dx, dy] = positions[(i + spin) % positions.length];
    ctx.fillStyle = colors[(i + spin) % colors.length];
    ctx.fillRect(ax + dx, ay + dy, 1, 1);
  }
}

function drawHeartFall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cathedral: Building,
  t: number
) {
  const startX = cathedral.x + Math.floor(cathedral.width / 2);
  const startY = cathedral.topY - 4 - 40 + 28;
  const T = 2200;
  const k = Math.min(1, t / T);
  const easeK = k * k;
  const hx = startX + (x - startX) * easeK;
  const hy = startY + (y - 8 - startY) * easeK + Math.sin(k * Math.PI * 2) * 2;
  // Pixel heart
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(Math.floor(hx) - 1, Math.floor(hy), 1, 1);
  ctx.fillRect(Math.floor(hx) + 1, Math.floor(hy), 1, 1);
  ctx.fillRect(Math.floor(hx), Math.floor(hy) + 1, 3, 1);
  ctx.fillRect(Math.floor(hx) + 1, Math.floor(hy) + 2, 1, 1);
  // Sparkle trail
  if (k < 0.9) {
    ctx.fillStyle = "rgba(255,222,60,0.6)";
    ctx.fillRect(Math.floor(hx) + 2, Math.floor(hy) - 1, 1, 1);
  }
}

function drawLighthouse(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  // Lighthouse on a small rocky island in the water, far left of harbour.
  const cx = 30;
  const waterLine = ZONE.waterTop + 4;
  // Rocky island base (dark grey pile)
  ctx.fillStyle = "#3a3030";
  ctx.fillRect(cx - 10, waterLine, 20, 3);
  ctx.fillRect(cx - 8, waterLine - 2, 16, 2);
  ctx.fillRect(cx - 6, waterLine - 4, 12, 2);
  ctx.fillStyle = "#5a4a4a";
  ctx.fillRect(cx - 6, waterLine - 4, 12, 1);
  ctx.fillRect(cx - 8, waterLine - 2, 16, 1);
  // Rock details
  ctx.fillStyle = "#1a1414";
  ctx.fillRect(cx - 9, waterLine + 1, 2, 1);
  ctx.fillRect(cx + 5, waterLine + 1, 3, 1);
  // Water lapping at rock base
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = -10; i <= 10; i += 2) {
    if ((i + Math.floor(frame / 6)) % 4 === 0) ctx.fillRect(cx + i, waterLine + 2, 1, 1);
  }
  // Lighthouse tower on top of rocks
  const baseY = waterLine - 4;
  const towerH = 32;
  const topY = baseY - towerH;
  const tx = cx - 3;
  // Stone foundation
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(tx - 1, baseY - 2, 8, 2);
  // Tower red/white stripes
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(tx, topY, 6, towerH);
  ctx.fillStyle = "#c44";
  ctx.fillRect(tx, topY + 8, 6, 5);
  ctx.fillRect(tx, topY + 20, 6, 5);
  // Top cap (gallery)
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(tx - 1, topY - 2, 8, 2);
  // Light room (lantern house)
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(tx + 1, topY - 5, 4, 3);
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(tx, topY - 6, 6, 1);
  // Dome roof
  ctx.fillStyle = "#c44";
  ctx.fillRect(tx + 1, topY - 8, 4, 2);
  ctx.fillRect(tx + 2, topY - 10, 2, 2);
  // Lightning rod
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(tx + 2, topY - 12, 1, 2);
  // Beam: sweep only upper hemisphere so it never shines into ground/water.
  const sweep = Math.sin(frame * 0.024);
  const ang = -Math.PI / 2 + sweep * 1.05;
  const beamLen = 90;
  const beamAlpha =
    tod === "night" || tod === "dusk" || tod === "dawn" ? 0.6 : 0.18;
  ctx.save();
  ctx.translate(tx + 3, topY - 3);
  ctx.rotate(ang);
  const grad = ctx.createLinearGradient(0, 0, beamLen, 0);
  grad.addColorStop(0, `rgba(255,239,200,${beamAlpha.toFixed(2)})`);
  grad.addColorStop(1, "rgba(255,239,200,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(beamLen, -7);
  ctx.lineTo(beamLen, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Bright glow at lantern
  ctx.fillStyle = `rgba(255,255,200,${beamAlpha.toFixed(2)})`;
  ctx.fillRect(tx + 2, topY - 4, 2, 1);
  // Lighthouse keeper at base on rocks, waving slowly
  const wave = Math.floor(frame / 24) % 2;
  const kx = cx + 6;
  const ky = baseY - 2;
  // Body
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(kx, ky - 3, 2, 3);
  // Head
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(kx, ky - 5, 2, 2);
  // Cap (yellow rain hat)
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(kx - 1, ky - 6, 4, 1);
  // Legs
  ctx.fillStyle = "#241a10";
  ctx.fillRect(kx, ky, 1, 1);
  ctx.fillRect(kx + 1, ky, 1, 1);
  // Waving arm
  if (wave === 0) {
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(kx + 2, ky - 4, 1, 1);
    ctx.fillRect(kx + 3, ky - 5, 1, 1);
  } else {
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(kx + 2, ky - 3, 1, 1);
  }
  // Pirate parrot on shoulder (sometimes)
  if (new Date().getDate() % 5 === 0) {
    ctx.fillStyle = "#39ff14";
    ctx.fillRect(kx - 1, ky - 7, 1, 2);
    ctx.fillStyle = "#ff4060";
    ctx.fillRect(kx - 1, ky - 6, 1, 1);
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(kx - 2, ky - 6, 1, 1);
    scenicHits.push({
      key: "parrot",
      x: kx - 3,
      y: ky - 8,
      w: 4,
      h: 4,
      label: "Parrot",
      lines: ["the keeper's parrot", "squawks at gulls"]
    });
  }
  scenicHits.push({
    key: "keeper",
    x: kx - 2,
    y: ky - 7,
    w: 7,
    h: 9,
    label: "Lighthouse keeper",
    lines: ["faithful keeper of the lamp", "waves to passing ships"]
  });
  scenicHits.push({
    key: "lighthouse",
    x: cx - 5,
    y: topY - 12,
    w: 12,
    h: towerH + 14,
    label: "Lighthouse",
    lines: ["beacon on rocky isle", "beam sweeps the harbour"]
  });
}

function drawMailman(ctx: CanvasRenderingContext2D, frame: number) {
  // Mailman walking the seawall, blue suit + sack
  const span = PIXEL_W - 100;
  const phase = (frame * 0.12) % (span * 2);
  const dx = phase < span ? phase : span * 2 - phase;
  const x = 50 + Math.floor(dx);
  const y = ZONE.seawallTop;
  const bob = Math.floor(frame / 6) % 2;
  // Body (navy blue uniform)
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(x, y - 5 - bob, 2, 3);
  // Head + cap
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 7 - bob, 2, 2);
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(x - 1, y - 8 - bob, 4, 1);
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x, y - 1, 1, 1);
    ctx.fillRect(x + 1, y, 1, 1);
  } else {
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 1, y - 1, 1, 1);
  }
  // Mail sack
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x + 2, y - 4 - bob, 3, 3);
  ctx.fillStyle = "#fffbe6";
  ctx.fillRect(x + 3, y - 3 - bob, 1, 1);
  scenicHits.push({
    key: "mailman",
    x: x - 2,
    y: y - 9,
    w: 8,
    h: 10,
    label: "Mailman",
    lines: ["delivering mail", "to every dock"]
  });
}

function drawSeaSerpent(ctx: CanvasRenderingContext2D, frame: number) {
  // Rare sea serpent: humps surface every ~30s for ~2s
  const cycle = 1800;
  const phase = frame % cycle;
  if (phase > 120) return;
  const seed = Math.floor(frame / cycle);
  if (seed % 3 !== 0) return;
  const baseX = 220 + (seed * 53) % 200;
  const baseY = ZONE.waterTop + 60;
  ctx.fillStyle = "#2a4a3a";
  // 3 humps
  for (let i = 0; i < 3; i++) {
    const hx = baseX + i * 14;
    const hy = baseY - Math.sin(phase * 0.06 + i) * 2;
    for (let dx = 0; dx < 8; dx++) {
      const h = Math.floor(Math.sin((dx / 8) * Math.PI) * 4);
      ctx.fillRect(hx + dx, hy - h, 1, h + 1);
    }
  }
  // Head (rears up at start)
  if (phase < 60) {
    const headT = phase / 60;
    const hx = baseX - 6;
    const hy = baseY - 8 - headT * 6;
    ctx.fillStyle = "#2a4a3a";
    ctx.fillRect(hx, hy, 5, 3);
    ctx.fillRect(hx + 1, hy - 1, 3, 1);
    // Eye
    ctx.fillStyle = "#ff4060";
    ctx.fillRect(hx + 1, hy + 1, 1, 1);
  }
  scenicHits.push({
    key: "serpent",
    x: baseX - 8,
    y: baseY - 12,
    w: 50,
    h: 16,
    label: "Sea serpent",
    lines: ["ancient leviathan", "rises from deep"]
  });
}

function drawConstructionCranes(ctx: CanvasRenderingContext2D, front: Building[]) {
  const now = performance.now();
  const DURATION = 8000;
  for (let i = constructionEffects.length - 1; i >= 0; i--) {
    if (now - constructionEffects[i].startT > DURATION) constructionEffects.splice(i, 1);
  }
  for (const eff of constructionEffects) {
    const b = front.find((bb) => bb.process === eff.proc);
    if (!b) continue;
    const t = (now - eff.startT) / DURATION;
    const fade = t > 0.85 ? (1 - (t - 0.85) / 0.15) : 1;
    const cx = b.x + Math.floor(b.width / 2);
    // Crane sits at seawall edge, towering up into sky
    const baseY = ZONE.seawallTop;
    const mastH = 36;
    const armSwing = Math.sin(t * Math.PI * 4) * 6;
    // Base footing
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(cx - 2, baseY - 2, 5, 2);
    // Mast (vertical, lattice pattern)
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(cx, baseY - mastH, 1, mastH);
    ctx.fillRect(cx + 2, baseY - mastH, 1, mastH);
    // Lattice X bars every 4px
    ctx.fillStyle = "#a37a2e";
    for (let y = baseY - mastH + 4; y < baseY - 2; y += 4) {
      ctx.fillRect(cx, y, 3, 1);
    }
    // Counterweight at top
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(cx - 1, baseY - mastH, 5, 2);
    // Operator cab
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(cx - 2, baseY - mastH + 2, 7, 3);
    ctx.fillStyle = PALETTE.window;
    ctx.fillRect(cx, baseY - mastH + 3, 2, 1);
    // Arm
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(cx + 2 + Math.round(armSwing), baseY - mastH + 6, 16, 1);
    ctx.fillRect(cx + 2 + Math.round(armSwing), baseY - mastH + 7, 16, 1);
    // Hook line + hook
    ctx.fillStyle = "#241a10";
    const hookX = cx + Math.round(armSwing) + 14;
    const hookDrop = 10 + Math.floor((t * 60) % 10);
    ctx.fillRect(hookX, baseY - mastH + 8, 1, hookDrop);
    ctx.fillRect(hookX - 1, baseY - mastH + 8 + hookDrop, 3, 1);
    // Flash label
    if (fade > 0.4) {
      ctx.font = "5px monospace";
      ctx.fillStyle = `rgba(255,222,60,${fade.toFixed(2)})`;
      ctx.textBaseline = "top";
      ctx.fillText("NEW", cx - 8, baseY - mastH - 8);
    }
  }
}

function registerBuildingHits(front: Building[], estab: Map<number, number>) {
  for (const b of front) {
    const traffic = b.ports.reduce(
      (acc, p) => acc + (estab.get(p.port) ?? 0),
      0
    );
    scenicHits.push({
      key: `bldg:${b.process}`,
      x: b.x,
      y: b.topY,
      w: b.width,
      h: b.height,
      label: b.process,
      lines: [
        b.process,
        `${b.ports.length} listening port${b.ports.length === 1 ? "" : "s"}`,
        traffic > 0 ? `${traffic} active conn${traffic === 1 ? "" : "s"}` : "no active conns",
        `ports: ${b.ports.slice(0, 4).map((p) => p.port).join(" ")}${b.ports.length > 4 ? " …" : ""}`
      ]
    });
  }
}

function registerMikaelaHit(front: Building[]) {
  for (const b of front) {
    if (!b.isCathedralAnchor) continue;
    const tx = b.x + Math.floor(b.width / 2) - 6;
    const towerBottom = b.topY - 4;
    const towerH = 40;
    const towerTop = towerBottom - towerH;
    scenicHits.push({
      key: "princess",
      x: tx + 1,
      y: towerTop + 24,
      w: 10,
      h: 8,
      label: "Mikaela",
      lines: ["princess Mikaela", "of the tower", "waving hello"]
    });
    return;
  }
}

function drawPalazzo(
  ctx: CanvasRenderingContext2D,
  running: DockerContainer[],
  stopped: DockerContainer[],
  frame: number,
  _sky?: SkyPalette
) {
  const px = PIXEL_W - 92;
  const py = 130;
  const pw = 86;
  const ph = ZONE.seawallTop - py;
  // Body
  ctx.fillStyle = PALETTE.palazzoWall;
  ctx.fillRect(px, py, pw, ph);
  // Roof
  ctx.fillStyle = PALETTE.palazzoRoof;
  ctx.fillRect(px - 2, py - 4, pw + 4, 4);
  // Chimney
  ctx.fillStyle = PALETTE.palazzoWall;
  ctx.fillRect(px + pw - 14, py - 12, 8, 8);
  ctx.fillStyle = PALETTE.palazzoRoof;
  ctx.fillRect(px + pw - 14, py - 13, 8, 1);
  // Windows (grid) — each lit window = 1 running container, hoverable
  const cols = 5;
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = px + 6 + c * 16;
      const wy = py + 6 + r * 18;
      ctx.fillStyle = PALETTE.palazzoTrim;
      ctx.fillRect(wx - 1, wy - 1, 8, 12);
      ctx.fillStyle = PALETTE.window;
      ctx.fillRect(wx, wy, 6, 10);
      const idx = r * cols + c;
      if (idx < running.length) {
        ctx.fillStyle = PALETTE.windowGlow;
        ctx.fillRect(wx + 1, wy + 1, 4, 8);
        const container = running[idx];
        scenicHits.push({
          key: `cont:${container.id}`,
          x: wx - 2,
          y: wy - 1,
          w: 9,
          h: 12,
          label: container.name,
          lines: [
            container.name || container.id,
            container.image,
            container.status,
            container.ports.length > 0
              ? container.ports
                  .slice(0, 2)
                  .map((p) => `${p.host_port ?? "·"}→${p.container_port}/${p.proto}`)
                  .join(" ")
              : "no exposed ports"
          ]
        });
      }
      ctx.fillStyle = PALETTE.windowShutter;
      ctx.fillRect(wx - 2, wy - 1, 1, 12);
      ctx.fillRect(wx + 6, wy - 1, 1, 12);
    }
  }
  // Balcony
  ctx.fillStyle = PALETTE.palazzoBalc;
  ctx.fillRect(px, py + ph - 10, pw, 2);
  for (let i = 0; i < pw; i += 3) {
    ctx.fillStyle = PALETTE.palazzoBalc;
    ctx.fillRect(px + i, py + ph - 8, 1, 6);
  }
  // Stone plaque sign above main entrance (pixel font for crisp scaling)
  const plaqueText = `DOCKER ${running.length}/${running.length + stopped.length}`;
  const dtw = pixelTextWidth(plaqueText);
  const ptw = dtw + 8;
  const px0 = px + Math.floor((pw - ptw) / 2);
  const py0 = py + 2;
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(px0 - 1, py0 - 1, ptw + 2, 9);
  ctx.fillStyle = "#e6c97a";
  ctx.fillRect(px0, py0, ptw, 7);
  ctx.fillStyle = "#a37a2e";
  ctx.fillRect(px0, py0 + 6, ptw, 1);
  drawPixelText(ctx, plaqueText, px0 + 4, py0 + 1, "#241a10");
  // Stopped containers as crates on the front terrace (small grey blocks)
  for (let i = 0; i < Math.min(stopped.length, 8); i++) {
    ctx.fillStyle = "#5a4a3a";
    ctx.fillRect(px + 4 + i * 8, py + ph - 6, 6, 3);
    ctx.fillStyle = "#3a2c1c";
    ctx.fillRect(px + 4 + i * 8, py + ph - 6, 6, 1);
  }
  // Smoke from chimney
  const phase = Math.floor(frame / 6) % 6;
  ctx.fillStyle = PALETTE.smoke;
  ctx.fillRect(px + pw - 12, py - 14 - phase, 4, 2);
  ctx.fillRect(px + pw - 10, py - 16 - phase, 2, 2);
}

function drawArchesInSeawall(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  // Stone arches every 90px-ish, opening into dark water underneath.
  const positions = [50, 160, 280, 410, 530];
  for (const x of positions) {
    const archW = 12;
    const archH = 8;
    const yBase = ZONE.seawallTop + ZONE.seawallHeight - 1;
    // Cut arch: fill with dark water peek
    ctx.fillStyle = darken(sky.waterDeep, 0.4);
    // Arch interior: rounded top
    for (let dy = 0; dy < archH; dy++) {
      const t = 1 - dy / archH;
      const span = Math.floor(archW * (1 - Math.cos(t * Math.PI / 2)));
      const w = Math.max(2, archW - span);
      ctx.fillRect(x - Math.floor(w / 2), yBase - dy, w, 1);
    }
    // Arch keystone (lighter stone)
    ctx.fillStyle = PALETTE.seawallTop;
    ctx.fillRect(x - 1, yBase - archH, 2, 1);
    // Side stones outlining
    ctx.fillStyle = PALETTE.seawallMortar;
    ctx.fillRect(x - Math.floor(archW / 2) - 1, yBase - archH + 1, 1, archH);
    ctx.fillRect(x + Math.floor(archW / 2), yBase - archH + 1, 1, archH);
  }
}

function drawSeawall(ctx: CanvasRenderingContext2D, _tod?: TimeOfDay) {
  ctx.fillStyle = PALETTE.seawallStone;
  ctx.fillRect(0, ZONE.seawallTop, PIXEL_W, ZONE.seawallHeight);
  // Top capstone
  ctx.fillStyle = PALETTE.seawallTop;
  ctx.fillRect(0, ZONE.seawallTop, PIXEL_W, 2);
  // Mortar lines for stone texture
  ctx.fillStyle = PALETTE.seawallMortar;
  for (let y = ZONE.seawallTop + 4; y < ZONE.seawallTop + ZONE.seawallHeight; y += 4) {
    for (let x = ((y / 4) | 0) % 8; x < PIXEL_W; x += 8) {
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // Shadow strip below
  ctx.fillStyle = PALETTE.seawallShadow;
  ctx.fillRect(0, ZONE.seawallTop + ZONE.seawallHeight, PIXEL_W, 1);
}

function drawAtmosphericFog(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  // Wispy fog: many short translucent horizontal streaks at varied y/length.
  const bandTop = 118;
  const bandH = 26;
  const fogColor = mixColor(sky.skyLow, "#ffffff", 0.55);
  const [fr, fg, fb] = parseColor(fogColor);
  for (let i = 0; i < 90; i++) {
    const y = bandTop + ((i * 17) % bandH);
    const distFromCenter = Math.abs((y - (bandTop + bandH / 2)) / (bandH / 2));
    const baseAlpha = (1 - distFromCenter) * 0.32;
    const x = (i * 53 + (i % 3) * 7) % (PIXEL_W + 60) - 30;
    const w = 14 + ((i * 11) % 60);
    const alpha = baseAlpha * (0.4 + ((i * 7) % 100) / 150);
    if (alpha < 0.03) continue;
    ctx.fillStyle = `rgba(${fr},${fg},${fb},${alpha.toFixed(2)})`;
    ctx.fillRect(x, y, w, 1);
  }
}

function drawChimneySmoke(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  // Top 3 buildings by port count get THICK smoke (busy processes).
  const sorted = [...front].sort((a, b) => b.ports.length - a.ports.length);
  const busy = new Set(sorted.slice(0, 3).map((b) => b.process));
  for (const b of front) {
    const isBusy = busy.has(b.process);
    if (!isBusy && (strHash(b.process) >> 6) % 2 !== 0) continue;
    const cx = b.x + Math.floor(b.width * 0.7) + 1;
    const cyTop = b.topY - 8;
    drawSmokePuff(ctx, cx, cyTop, frame + strHash(b.process) % 60, false, isBusy ? b.ports.length : 1);
  }
}

function drawBackChimneySmoke(
  ctx: CanvasRenderingContext2D,
  back: Building[],
  frame: number
) {
  for (const b of back) {
    if ((strHash(b.process) >> 3) % 3 !== 0) continue;
    const cx = b.x + Math.floor(b.width * 0.6);
    const cyTop = b.topY - 4;
    drawSmokePuff(ctx, cx, cyTop, frame + strHash(b.process) % 90, true);
  }
}

function drawSmokePuff(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  faded: boolean = false,
  intensity: number = 1
) {
  // intensity 1 = normal, >1 = thicker (busy process)
  const puffCount = Math.min(8, 4 + intensity);
  const baseSize = Math.min(3, 1 + Math.floor(intensity / 3));
  for (let i = 0; i < puffCount; i++) {
    const phase = (frame + i * 12) % 70;
    const dy = -phase * 0.55;
    const drift = Math.sin(phase * 0.1 + i) * (1.5 + intensity * 0.3);
    const py = y + dy;
    if (py < 0) continue;
    const alpha = (1 - phase / 70) * (faded ? 0.4 : 0.7);
    if (alpha < 0.05) continue;
    const size = baseSize + Math.floor(phase / 18);
    ctx.fillStyle = `rgba(218,218,228,${alpha.toFixed(2)})`;
    ctx.fillRect(Math.floor(x + drift), Math.floor(py), size, size);
  }
}

function drawBridge(ctx: CanvasRenderingContext2D, front: Building[], sky: SkyPalette) {
  // Connect 2 specific buildings (4th and 5th) w/ stone arch over an alley.
  if (front.length < 6) return;
  const a = front[3];
  const b = front[4];
  if (!a || !b) return;
  const gapStart = a.x + a.width - 2;
  const gapEnd = b.x + 2;
  if (gapEnd - gapStart < 6) return;
  const bridgeY = Math.min(a.topY, b.topY) + 20;
  const archH = 12;
  const w = gapEnd - gapStart;
  // Stone deck top
  ctx.fillStyle = PALETTE.seawallTop;
  ctx.fillRect(gapStart, bridgeY, w, 2);
  ctx.fillStyle = PALETTE.seawallStone;
  ctx.fillRect(gapStart, bridgeY + 2, w, 4);
  // Arch underneath
  ctx.fillStyle = darken(sky.skyHigh, 0.15);
  for (let dy = 0; dy < archH; dy++) {
    const t = dy / archH;
    const span = Math.floor(w * Math.sin(t * Math.PI) * 0.45);
    if (span <= 0) continue;
    ctx.fillRect(gapStart + Math.floor(w / 2) - span, bridgeY + 6 + dy, span * 2, 1);
  }
  // Railing posts
  for (let x = gapStart + 1; x < gapEnd; x += 3) {
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x, bridgeY - 2, 1, 2);
  }
  // Tiny figure crossing
  const phase = (performance.now() / 80) % (w + 8);
  const fx = Math.floor(gapStart + phase - 4);
  if (fx >= gapStart && fx < gapEnd) {
    ctx.fillStyle = "#3a5a78";
    ctx.fillRect(fx, bridgeY - 4, 1, 2);
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(fx, bridgeY - 5, 1, 1);
  }
}

function drawStoneSteps(ctx: CanvasRenderingContext2D, front: Building[]) {
  // Between every other pair of buildings, draw stone steps descending to seawall.
  const stepColor = "#7a6a5a";
  const stepShadow = "#3a2c1c";
  for (let i = 1; i < front.length; i += 3) {
    const b1 = front[i - 1];
    const b2 = front[i];
    if (!b1 || !b2) continue;
    const gx = Math.floor((b1.x + b1.width + b2.x) / 2) - 4;
    // Don't render if buildings already touch / overlap
    if (Math.abs(b1.x + b1.width - b2.x) > 6) continue;
    const baseY = ZONE.seawallTop;
    // 3 steps descending into seawall
    for (let s = 0; s < 3; s++) {
      const sw = 8 + s * 2;
      const sx = gx - s;
      const sy = baseY - 4 + s;
      ctx.fillStyle = stepColor;
      ctx.fillRect(sx, sy, sw, 1);
      ctx.fillStyle = stepShadow;
      ctx.fillRect(sx, sy + 1, sw, 1);
    }
  }
}

function drawLampPosts(ctx: CanvasRenderingContext2D, tod: TimeOfDay, frame: number, theme: ThemeKind) {
  if (theme === "caribbean") {
    drawPalmTrees(ctx, frame);
    return;
  }
  const lit = tod === "night" || tod === "dusk" || tod === "dawn";
  const positions = [40, 130, 220, 310, 400, 490, 540];
  for (const x of positions) {
    const baseY = ZONE.seawallTop;
    // Post
    ctx.fillStyle = "#1a1410";
    ctx.fillRect(x, baseY - 12, 1, 12);
    // Crossbar
    ctx.fillRect(x - 1, baseY - 13, 3, 1);
    // Lamp body
    ctx.fillStyle = lit ? "#ffde3c" : "#3a3028";
    ctx.fillRect(x - 1, baseY - 16, 3, 3);
    ctx.fillStyle = "#1a1410";
    ctx.fillRect(x - 1, baseY - 17, 3, 1);
    if (lit) {
      // Glow halo
      const flick = ((frame + x) % 60) < 50 ? 1 : 0.7;
      ctx.fillStyle = `rgba(255,222,60,${(0.18 * flick).toFixed(2)})`;
      for (let r = 8; r > 1; r--) {
        ctx.fillRect(x - r, baseY - 15 - r, r * 2 + 1, 1);
      }
      // Bright center
      ctx.fillStyle = "rgba(255,255,200,0.9)";
      ctx.fillRect(x, baseY - 15, 1, 1);
    }
  }
}

function drawPalmTrees(ctx: CanvasRenderingContext2D, frame: number) {
  const positions = [40, 130, 220, 310, 400, 490, 540];
  for (const x of positions) {
    const baseY = ZONE.seawallTop;
    const sway = Math.sin((frame + x) * 0.02) * 1;
    // Trunk
    ctx.fillStyle = "#5a3a1c";
    ctx.fillRect(x, baseY - 18, 2, 18);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(x, baseY - 16, 1, 2);
    ctx.fillRect(x, baseY - 10, 1, 2);
    ctx.fillRect(x, baseY - 4, 1, 2);
    // Fronds (5 drooping leaves)
    ctx.fillStyle = "#5fa371";
    const tx = x + 1 + Math.round(sway);
    const ty = baseY - 18;
    // top fronds
    ctx.fillRect(tx - 5, ty - 1, 4, 1);
    ctx.fillRect(tx - 6, ty, 2, 1);
    ctx.fillRect(tx + 1, ty - 1, 4, 1);
    ctx.fillRect(tx + 5, ty, 2, 1);
    ctx.fillRect(tx - 3, ty - 3, 6, 1);
    ctx.fillRect(tx, ty - 4, 1, 1);
    // Brighter highlights
    ctx.fillStyle = "#86c7ff";
    ctx.fillRect(tx - 1, ty - 4, 3, 1);
    // Coconuts
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(tx - 1, ty + 1, 1, 1);
    ctx.fillRect(tx + 2, ty + 1, 1, 1);
  }
}

function drawSpottyTheCat(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  if (front.length < 3) return;
  const sorted = [...front].sort((a, b) => b.height - a.height);
  const target = sorted.find((b) => !b.isCathedralAnchor) ?? sorted[1];
  if (!target) return;
  const rooftopBaseY = target.topY - 2;
  const leapCycle = 360;
  const leapPhase = frame % leapCycle;
  const leaping = leapPhase < 30;
  const leapArc = leaping ? Math.sin((leapPhase / 30) * Math.PI) * 8 : 0;
  const rooftopY = rooftopBaseY - leapArc;
  // Move Spotty to LEFT corner of roof so it doesn't sit on the plaque
  const cx = target.x + 6;
  const tailWag = Math.floor(frame / 16) % 2;
  // Tail wagging
  ctx.fillStyle = "#241a10";
  ctx.fillRect(cx - 5, rooftopY - 2 - tailWag, 1, 1);
  ctx.fillRect(cx - 4, rooftopY - 1, 1, 1);
  // Body white
  ctx.fillStyle = "#fffaf2";
  ctx.fillRect(cx - 3, rooftopY - 2, 5, 2);
  ctx.fillRect(cx + 2, rooftopY - 3, 2, 2);
  // Black spots
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(cx - 2, rooftopY - 2, 1, 1);
  ctx.fillRect(cx, rooftopY - 1, 1, 1);
  ctx.fillRect(cx + 1, rooftopY - 2, 1, 1);
  // Ears
  ctx.fillStyle = "#fffaf2";
  ctx.fillRect(cx + 2, rooftopY - 4, 1, 1);
  ctx.fillRect(cx + 3, rooftopY - 4, 1, 1);
  // Eyes
  ctx.fillStyle = "#39ff14";
  ctx.fillRect(cx + 2, rooftopY - 3, 1, 1);
  // Legs
  ctx.fillStyle = "#fffaf2";
  ctx.fillRect(cx - 2, rooftopY, 1, 1);
  ctx.fillRect(cx + 2, rooftopY, 1, 1);
  // Register hit
  scenicHits.push({
    key: "spotty",
    x: cx - 5,
    y: rooftopY - 5,
    w: 10,
    h: 7,
    label: "Spotty",
    lines: ["Spotty the rooftop cat", "watches over harbour", "tail wag: contented"]
  });
}

function drawDollyTheDog(
  ctx: CanvasRenderingContext2D,
  frame: number
) {
  // Pomeranian trotting along seawall (slow gait so users can hover).
  const span = PIXEL_W - 200;
  const period = span * 2;
  const phase = (frame * 0.18) % period;
  const dx = phase < span ? phase : period - phase;
  const facing = phase < span ? 1 : -1;
  const x = 80 + Math.floor(dx);
  const y = ZONE.seawallTop;
  const bob = Math.floor(frame / 6) % 2;
  // Body fluffy (cream)
  ctx.fillStyle = "#f5e3b8";
  ctx.fillRect(x, y - 3, 5, 3);
  // Fluff hint
  ctx.fillStyle = "#fff2cf";
  ctx.fillRect(x, y - 3, 1, 1);
  ctx.fillRect(x + 4, y - 3, 1, 1);
  // Head
  ctx.fillStyle = "#f5e3b8";
  const headX = x + (facing > 0 ? 4 : 0);
  ctx.fillRect(headX, y - 5, 2, 2);
  // Ears (pointed)
  ctx.fillStyle = "#c9a55c";
  ctx.fillRect(headX, y - 6, 1, 1);
  ctx.fillRect(headX + 1, y - 6, 1, 1);
  // Eye
  ctx.fillStyle = "#241a10";
  ctx.fillRect(headX + (facing > 0 ? 1 : 0), y - 4, 1, 1);
  // Nose
  ctx.fillRect(headX + (facing > 0 ? 2 : -1), y - 4, 1, 1);
  // Curly tail
  const tailX = x - (facing > 0 ? 1 : -5);
  ctx.fillRect(tailX, y - 4, 1, 1);
  ctx.fillRect(tailX + (facing > 0 ? -1 : 1), y - 5, 1, 1);
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x + 1, y, 1, 1);
    ctx.fillRect(x + 3, y, 1, 1);
  } else {
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 4, y, 1, 1);
  }
  // Bouncing red ball ahead of Dolly
  const ballX = x + facing * 10;
  const ballBounce = Math.abs(Math.sin(frame * 0.12)) * 6;
  const by = y - 2 - ballBounce;
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(ballX, by, 2, 2);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(ballX, by, 1, 1);
  // Hit
  scenicHits.push({
    key: "dolly",
    x: x - 1,
    y: y - 7,
    w: 8,
    h: 9,
    label: "Dolly",
    lines: ["Dolly the Pomeranian", "chasing her ball", "very good girl"]
  });
}

function drawMessageInBottle(
  ctx: CanvasRenderingContext2D,
  frame: number
) {
  // Floating bottle drifts slowly across far water.
  const span = PIXEL_W + 60;
  const phase = (frame * 0.08) % span;
  const x = -20 + phase;
  const y = ZONE.waterTop + 60 + Math.sin(frame * 0.05) * 1;
  if (x < -10 || x > PIXEL_W) return;
  // Bottle body (glass green)
  ctx.fillStyle = "#3a7a4a";
  ctx.fillRect(x, y, 6, 3);
  ctx.fillStyle = "#5fa371";
  ctx.fillRect(x, y, 6, 1);
  // Neck
  ctx.fillStyle = "#3a7a4a";
  ctx.fillRect(x + 6, y + 1, 2, 1);
  // Cork
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x + 8, y + 1, 1, 1);
  // Highlight
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fillRect(x + 1, y, 1, 1);
  // Hit
  scenicHits.push({
    key: "bottle",
    x: Math.floor(x) - 1,
    y: Math.floor(y) - 1,
    w: 11,
    h: 5,
    label: "Message in a bottle",
    lines: ["obicham te muti"]
  });
}

function drawUFO(ctx: CanvasRenderingContext2D, frame: number) {
  const hr = new Date().getHours();
  if (hr !== 3) return;
  const x = (frame * 1.5) % (PIXEL_W + 60) - 30;
  const y = 40 + Math.sin(frame * 0.04) * 4;
  // Saucer body
  ctx.fillStyle = "#9ab2cd";
  ctx.fillRect(x - 5, y, 10, 2);
  ctx.fillRect(x - 7, y + 1, 14, 1);
  // Dome
  ctx.fillStyle = "#a8e0ff";
  ctx.fillRect(x - 2, y - 2, 4, 2);
  // Lights
  ctx.fillStyle = (frame >> 2) % 2 === 0 ? "#ff4060" : "#39ff14";
  ctx.fillRect(x - 5, y + 2, 1, 1);
  ctx.fillRect(x + 4, y + 2, 1, 1);
  // Tractor beam
  ctx.fillStyle = "rgba(57,255,20,0.18)";
  ctx.fillRect(Math.floor(x) - 2, Math.floor(y) + 3, 5, 14);
  // Hit
  scenicHits.push({
    key: "ufo",
    x: Math.floor(x) - 8,
    y: Math.floor(y) - 3,
    w: 16,
    h: 8,
    label: "UFO",
    lines: ["unidentified", "floating object", "3 AM visitor"]
  });
}

function drawWhaleSpout(ctx: CanvasRenderingContext2D, frame: number) {
  // Rare whale spout in distant water (far horizon area)
  const cycle = 1800;
  const phase = frame % cycle;
  if (phase > 240) return;
  const x = 380 + Math.sin(frame * 0.003) * 30;
  const y = ZONE.waterTop + 4;
  // Body hump
  ctx.fillStyle = "#3a4a5a";
  ctx.fillRect(Math.floor(x) - 4, y, 8, 1);
  ctx.fillRect(Math.floor(x) - 2, y - 1, 4, 1);
  // Spout
  if (phase < 80) {
    const sh = phase / 3;
    ctx.fillStyle = "rgba(220,235,245,0.7)";
    ctx.fillRect(Math.floor(x), y - sh, 1, sh);
    ctx.fillRect(Math.floor(x) - 1, y - sh - 2, 3, 2);
  }
  scenicHits.push({
    key: "whale",
    x: Math.floor(x) - 6,
    y: y - 18,
    w: 12,
    h: 22,
    label: "Whale",
    lines: ["a passing whale", "spouts hello"]
  });
}

function drawMermaid(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "goldenHour" && tod !== "dusk") return;
  // On a rock near right side foreground water
  const x = 80;
  const y = ZONE.waterTop + 28;
  // Rock
  ctx.fillStyle = "#3a3030";
  ctx.fillRect(x - 4, y - 1, 9, 3);
  ctx.fillStyle = "#5a4a4a";
  ctx.fillRect(x - 4, y - 1, 9, 1);
  // Tail
  const wag = Math.floor(frame / 20) % 2;
  ctx.fillStyle = "#5fa371";
  ctx.fillRect(x, y - 3, 3, 2);
  ctx.fillRect(x + 3, y - 4 + wag, 2, 2);
  ctx.fillRect(x + 5, y - 5 + wag, 2, 1);
  // Body
  ctx.fillStyle = "#e6c4a8";
  ctx.fillRect(x - 1, y - 5, 3, 2);
  // Hair (long red)
  ctx.fillStyle = "#a64a36";
  ctx.fillRect(x - 2, y - 7, 4, 2);
  ctx.fillRect(x - 1, y - 5, 1, 1);
  ctx.fillRect(x + 2, y - 5, 1, 1);
  scenicHits.push({
    key: "mermaid",
    x: x - 4,
    y: y - 8,
    w: 12,
    h: 10,
    label: "Mermaid",
    lines: ["a mermaid sings", "at golden hour"]
  });
}

function drawTigger(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  if (front.length < 5) return;
  // Orange tabby on different building from Spotty, sit on RIGHT corner of roof
  const target = front[Math.floor(front.length * 0.7)];
  if (!target) return;
  const rooftopY = target.topY - 2;
  const cx = target.x + target.width - 6;
  const tailWag = Math.floor(frame / 20) % 2;
  ctx.fillStyle = "#241a10";
  ctx.fillRect(cx - 5, rooftopY - 2 - tailWag, 1, 1);
  ctx.fillRect(cx - 4, rooftopY - 1, 1, 1);
  // Orange body
  ctx.fillStyle = "#e88c3a";
  ctx.fillRect(cx - 3, rooftopY - 2, 5, 2);
  ctx.fillRect(cx + 2, rooftopY - 3, 2, 2);
  // Tabby stripes
  ctx.fillStyle = "#a44818";
  ctx.fillRect(cx - 2, rooftopY - 2, 1, 1);
  ctx.fillRect(cx, rooftopY - 1, 1, 1);
  ctx.fillRect(cx + 1, rooftopY - 2, 1, 1);
  // Ears
  ctx.fillStyle = "#e88c3a";
  ctx.fillRect(cx + 2, rooftopY - 4, 1, 1);
  ctx.fillRect(cx + 3, rooftopY - 4, 1, 1);
  // Eyes
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(cx + 2, rooftopY - 3, 1, 1);
  // Legs
  ctx.fillStyle = "#e88c3a";
  ctx.fillRect(cx - 2, rooftopY, 1, 1);
  ctx.fillRect(cx + 2, rooftopY, 1, 1);
  scenicHits.push({
    key: "tigger",
    x: cx - 5,
    y: rooftopY - 5,
    w: 10,
    h: 7,
    label: "Tigger",
    lines: ["Tigger the orange cat", "nemesis of Spotty"]
  });
}

function drawOwlInBelfry(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night" && tod !== "dusk") return;
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (!cathedral) return;
  const tx = cathedral.x + Math.floor(cathedral.width / 2) - 6;
  const towerH = 40;
  const towerTop = cathedral.topY - 4 - towerH;
  // Owl perched in belfry arch
  const ox = tx + 3;
  const oy = towerTop + 8;
  const blink = (frame % 200) < 6;
  ctx.fillStyle = "#5a3a28";
  ctx.fillRect(ox, oy, 3, 3);
  // Eyes
  ctx.fillStyle = blink ? "#5a3a28" : "#ffde3c";
  ctx.fillRect(ox, oy, 1, 1);
  ctx.fillRect(ox + 2, oy, 1, 1);
  // Beak
  ctx.fillStyle = "#241a10";
  ctx.fillRect(ox + 1, oy + 1, 1, 1);
  scenicHits.push({
    key: "owl",
    x: ox - 1,
    y: oy - 1,
    w: 5,
    h: 5,
    label: "Belfry owl",
    lines: ["wise owl watches", "from cathedral belfry"]
  });
}

function drawBatAtNight(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night") return;
  const x = (Math.sin(frame * 0.02) * 200 + PIXEL_W / 2) | 0;
  const y = 70 + Math.sin(frame * 0.07) * 10;
  const flap = Math.floor(frame / 5) % 2;
  ctx.fillStyle = "#1a1410";
  if (flap === 0) {
    ctx.fillRect(x - 2, y, 1, 1);
    ctx.fillRect(x + 2, y, 1, 1);
    ctx.fillRect(x, y, 1, 1);
  } else {
    ctx.fillRect(x - 3, y + 1, 1, 1);
    ctx.fillRect(x + 3, y + 1, 1, 1);
    ctx.fillRect(x, y, 1, 1);
  }
}

function drawSmudgeTheCat(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  if (front.length < 5) return;
  // 3rd cat on a third rooftop different from Spotty/Tigger
  const sorted = [...front].sort((a, b) => b.height - a.height);
  const target = sorted[2];
  if (!target) return;
  const rooftopY = target.topY - 2;
  const cx = target.x + Math.floor(target.width * 0.3);
  const wave = Math.floor(frame / 24) % 2;
  // Grey body
  ctx.fillStyle = "#7a7a82";
  ctx.fillRect(cx - 2, rooftopY - 2, 4, 2);
  ctx.fillRect(cx + 2, rooftopY - 3, 2, 2);
  // Dark grey patches
  ctx.fillStyle = "#4a4a52";
  ctx.fillRect(cx - 1, rooftopY - 2, 1, 1);
  ctx.fillRect(cx + 1, rooftopY - 1, 1, 1);
  // Tail
  ctx.fillStyle = "#4a4a52";
  ctx.fillRect(cx - 4, rooftopY - 1 - wave, 1, 1);
  // Ears
  ctx.fillStyle = "#7a7a82";
  ctx.fillRect(cx + 2, rooftopY - 4, 1, 1);
  ctx.fillRect(cx + 3, rooftopY - 4, 1, 1);
  // Eyes
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(cx + 2, rooftopY - 3, 1, 1);
  // Legs
  ctx.fillStyle = "#7a7a82";
  ctx.fillRect(cx - 1, rooftopY, 1, 1);
  ctx.fillRect(cx + 2, rooftopY, 1, 1);
  scenicHits.push({
    key: "smudge",
    x: cx - 4,
    y: rooftopY - 5,
    w: 10,
    h: 7,
    label: "Smudge",
    lines: ["Smudge the grey tabby", "third of the harbour cats"]
  });
}

function drawSubmarinePeriscope(ctx: CanvasRenderingContext2D, frame: number) {
  // Very rare: periscope pokes up in far water for ~3s every ~60s
  const cycle = 3600;
  const phase = frame % cycle;
  if (phase > 180) return;
  const seed = Math.floor(frame / cycle);
  if (seed % 4 !== 0) return;
  const x = 360 + ((seed * 47) % 220);
  const y = ZONE.waterTop + 14;
  // Periscope shaft
  ctx.fillStyle = "#3a4a4c";
  ctx.fillRect(x, y - 6, 1, 6);
  // Eyepiece head
  ctx.fillStyle = "#5a6a6c";
  ctx.fillRect(x - 1, y - 8, 3, 2);
  // Lens glint
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x + 1, y - 7, 1, 1);
  // Wake around periscope
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = -3; i <= 3; i++) {
    if ((i + frame) % 2 === 0) ctx.fillRect(x + i, y, 1, 1);
  }
  scenicHits.push({
    key: "submarine",
    x: x - 3,
    y: y - 10,
    w: 8,
    h: 12,
    label: "Submarine",
    lines: ["periscope spotted", "she dives again"]
  });
}

function drawBuntingOnBridge(ctx: CanvasRenderingContext2D, front: Building[]) {
  if (front.length < 6) return;
  const a = front[3];
  const b = front[4];
  if (!a || !b) return;
  const gapStart = a.x + a.width - 2;
  const gapEnd = b.x + 2;
  if (gapEnd - gapStart < 6) return;
  const bridgeY = Math.min(a.topY, b.topY) + 20;
  // Day-of-week colored bunting
  const day = new Date().getDay();
  const palettes: Record<number, string[]> = {
    0: ["#e25c66", "#ffffff", "#e25c66"], // Sun
    1: ["#3a5a78", "#86c7ff", "#3a5a78"], // Mon
    2: ["#5fa371", "#ffde3c", "#5fa371"], // Tue
    3: ["#b464ff", "#e25c66", "#b464ff"], // Wed
    4: ["#ff8c28", "#ffde3c", "#ff8c28"], // Thu
    5: ["#39ff14", "#00f5ff", "#39ff14"], // Fri
    6: ["#ffde3c", "#e25c66", "#ffde3c"]  // Sat
  };
  const cols = palettes[day];
  for (let x = gapStart; x < gapEnd; x += 3) {
    const c = cols[(x - gapStart) % cols.length];
    ctx.fillStyle = c;
    ctx.fillRect(x, bridgeY - 5, 2, 2);
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x, bridgeY - 6, 1, 1);
  }
}

function drawJukebox(ctx: CanvasRenderingContext2D, frame: number, musicOn: boolean, seen: boolean) {
  const x = 90;
  const baseY = ZONE.seawallTop;
  // Body
  ctx.fillStyle = "#5a3a1c";
  ctx.fillRect(x - 3, baseY - 8, 8, 8);
  // Top dome
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x - 3, baseY - 11, 8, 3);
  ctx.fillRect(x - 2, baseY - 12, 6, 1);
  // Glass display
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(x - 2, baseY - 10, 6, 2);
  if (musicOn) {
    const bars = ["#e25c66", "#ffde3c", "#39ff14", "#00f5ff", "#b464ff", "#ff8c28"];
    for (let i = 0; i < 6; i++) {
      const h = 1 + Math.floor(Math.abs(Math.sin(frame * 0.2 + i)) * 2);
      ctx.fillStyle = bars[i];
      ctx.fillRect(x - 2 + i, baseY - 9 + (2 - h), 1, h);
    }
  } else {
    // Dim flat bars when off
    ctx.fillStyle = "#3a3030";
    ctx.fillRect(x - 2, baseY - 9, 6, 1);
  }
  // Speaker grille
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(x - 2, baseY - 6, 6, 1);
  ctx.fillRect(x - 2, baseY - 4, 6, 1);
  ctx.fillRect(x - 2, baseY - 2, 6, 1);
  // Note glyph
  ctx.fillStyle = musicOn ? "#ffde3c" : "#5a4a2a";
  ctx.fillRect(x + 1, baseY - 7, 1, 3);
  ctx.fillRect(x + 1, baseY - 4, 2, 1);
  // First-time only tiny pulsing note above jukebox to hint at clickability
  if (!musicOn && !seen) {
    const bob = Math.floor(frame / 20) % 2;
    const py = baseY - 15 - bob;
    const px = x;
    const pulse = (frame / 12) % 2 < 1;
    ctx.fillStyle = pulse ? "#ffde3c" : "#a37a2e";
    ctx.fillRect(px, py, 1, 3);
    ctx.fillRect(px, py + 3, 2, 1);
  }
  scenicHits.push({
    key: "jukebox",
    x: x - 4,
    y: baseY - 13,
    w: 10,
    h: 14,
    label: "Jukebox",
    lines: [musicOn ? "click to stop music" : "click to play music"]
  });
}

function drawOldManAndPigeons(ctx: CanvasRenderingContext2D, frame: number) {
  const x = 170;
  const baseY = ZONE.seawallTop;
  // Bench
  ctx.fillStyle = "#5a3a1c";
  ctx.fillRect(x - 4, baseY - 3, 12, 1);
  ctx.fillRect(x - 4, baseY - 1, 1, 2);
  ctx.fillRect(x + 7, baseY - 1, 1, 2);
  // Old man sitting
  ctx.fillStyle = "#3a2c2a";
  ctx.fillRect(x, baseY - 6, 3, 3);
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, baseY - 8, 3, 2);
  // Hat
  ctx.fillStyle = "#3a2c1c";
  ctx.fillRect(x - 1, baseY - 9, 5, 1);
  // Pigeons (3 little blobs that hop)
  const hop = Math.floor(frame / 30) % 2;
  ctx.fillStyle = "#5a5a5a";
  ctx.fillRect(x + 5, baseY - 1 - hop, 2, 1);
  ctx.fillRect(x + 9, baseY - 1, 2, 1);
  ctx.fillRect(x - 2, baseY - 1 - (1 - hop), 2, 1);
  scenicHits.push({
    key: "oldman",
    x: x - 2,
    y: baseY - 10,
    w: 14,
    h: 10,
    label: "Old man",
    lines: ["feeds the pigeons", "every dusk"]
  });
}

function drawLoversOnBridge(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "goldenHour" && tod !== "dusk") return;
  if (front.length < 6) return;
  const a = front[3];
  const b = front[4];
  if (!a || !b) return;
  const gapStart = a.x + a.width - 2;
  const gapEnd = b.x + 2;
  if (gapEnd - gapStart < 6) return;
  const bridgeY = Math.min(a.topY, b.topY) + 20;
  const mid = Math.floor((gapStart + gapEnd) / 2);
  // Two figures kissing (silhouettes)
  ctx.fillStyle = "#241a10";
  ctx.fillRect(mid - 2, bridgeY - 5, 1, 4);
  ctx.fillRect(mid - 2, bridgeY - 6, 1, 1);
  ctx.fillRect(mid, bridgeY - 5, 1, 4);
  ctx.fillRect(mid, bridgeY - 6, 1, 1);
  // Heart
  if (Math.floor(frame / 30) % 2 === 0) {
    ctx.fillStyle = "#e25c66";
    ctx.fillRect(mid - 1, bridgeY - 8, 2, 1);
  }
}

function drawChildren(ctx: CanvasRenderingContext2D, frame: number) {
  // Tag chase: chaser (red) follows tagger (blue) with slight lag. Roles flip every ~10s.
  const span = 220;
  const t = (frame * 0.3) % (span * 2);
  const baseX = t < span ? t : span * 2 - t;
  const dir = t < span ? 1 : -1;
  const role = Math.floor(frame / 600) % 2;
  const y = ZONE.seawallTop;
  const bob = Math.floor(frame / 6) % 2;
  const kidA = 240 + Math.floor(baseX);
  const kidB = kidA - dir * 12; // chaser 12px behind
  drawChild(ctx, kidA, y, bob, role === 0 ? "#e25c66" : "#3a5a78");
  drawChild(ctx, kidB, y, 1 - bob, role === 0 ? "#3a5a78" : "#e25c66");
  // Exclamation when close
  if ((frame % 40) < 20) {
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(kidA + 1, y - 9, 1, 2);
    ctx.fillRect(kidA + 1, y - 11, 1, 1);
  }
}

function drawChild(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bob: number,
  shirt: string
) {
  ctx.fillStyle = shirt;
  ctx.fillRect(x, y - 4 - bob, 2, 2);
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 6 - bob, 2, 2);
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x, y - 1, 1, 1);
  ctx.fillRect(x + 1, y - 1, 1, 1);
}

function drawHeatMap(
  ctx: CanvasRenderingContext2D,
  on: boolean,
  estab: Map<number, number>,
  buildings: Building[],
  frame: number
) {
  if (!on) return;
  const front = buildings.filter((b) => !b.back);
  for (const b of front) {
    const traffic = b.ports.reduce(
      (acc, p) => acc + (estab.get(p.port) ?? 0),
      0
    );
    if (traffic <= 0) continue;
    const intensity = Math.min(1, traffic / 10);
    const pulse = (Math.sin(frame * 0.1) + 1) / 2;
    ctx.fillStyle = `rgba(255,64,96,${(intensity * (0.25 + pulse * 0.15)).toFixed(2)})`;
    ctx.fillRect(b.x, b.topY, b.width, b.height);
  }
}

function drawNetworkGraph(
  ctx: CanvasRenderingContext2D,
  on: boolean,
  hits: ShipHit[],
  estab: Map<number, number>,
  frame: number
) {
  if (!on) return;
  // Draw glowing lines between all boats with traffic. Pulse along line.
  for (let i = 0; i < hits.length; i++) {
    for (let j = i + 1; j < hits.length; j++) {
      const a = hits[i];
      const b = hits[j];
      const ax = a.x + a.w / 2;
      const ay = a.y + a.h / 2;
      const bx = b.x + b.w / 2;
      const by = b.y + b.h / 2;
      const traffic =
        (estab.get(a.conn.port) ?? 0) + (estab.get(b.conn.port) ?? 0);
      const intensity = Math.min(1, 0.2 + traffic * 0.1);
      ctx.strokeStyle = `rgba(0,245,255,${(0.35 * intensity).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      // Pulse dot moving along line
      const t = ((frame + i * 7 + j * 11) % 90) / 90;
      const px = ax + (bx - ax) * t;
      const py = ay + (by - ay) * t;
      ctx.fillStyle = "rgba(255,233,168,0.9)";
      ctx.fillRect(Math.floor(px), Math.floor(py), 1, 1);
    }
  }
}

function drawSparklineAboveSelected(
  ctx: CanvasRenderingContext2D,
  selectedKey: string | null,
  hits: ShipHit[]
) {
  // Sparkline above every active boat + bigger one for selected.
  for (const hit of hits) {
    const hist = portHistory.get(hit.conn.port);
    if (!hist || hist.length < 2) continue;
    const max = Math.max(1, ...hist);
    if (max === 0) continue;
    const isSelected = hit.key === selectedKey;
    const w = isSelected ? 40 : Math.min(28, hit.w + 4);
    const h = isSelected ? 8 : 4;
    const sx = hit.x + Math.floor((hit.w - w) / 2);
    const sy = hit.y - h - 2;
    if (isSelected) {
      ctx.fillStyle = "rgba(20,12,40,0.7)";
      ctx.fillRect(sx, sy, w, h);
    }
    ctx.fillStyle = isSelected
      ? "rgba(255,233,168,0.8)"
      : "rgba(255,233,168,0.55)";
    for (let i = 0; i < hist.length; i++) {
      const x = sx + Math.floor((i / Math.max(1, hist.length - 1)) * (w - 1));
      const val = hist[i] / max;
      const yy = sy + h - 1 - Math.floor(val * (h - 2));
      ctx.fillRect(x, yy, 1, 1);
    }
  }
}

function drawPirateFlagDay13(ctx: CanvasRenderingContext2D, front: Building[]) {
  const d = new Date();
  if (d.getDate() !== 13) return;
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (!cathedral) return;
  const tx = cathedral.x + Math.floor(cathedral.width / 2) - 6;
  const towerTop = cathedral.topY - 4 - 40;
  // Flag pole next to spire
  ctx.fillStyle = "#241a10";
  ctx.fillRect(tx + 11, towerTop - 16, 1, 8);
  // Flag (black)
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(tx + 12, towerTop - 16, 7, 4);
  // Skull
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(tx + 14, towerTop - 15, 3, 2);
  // Eye sockets
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(tx + 14, towerTop - 15, 1, 1);
  ctx.fillRect(tx + 16, towerTop - 15, 1, 1);
  // Crossbones (X)
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(tx + 13, towerTop - 13, 1, 1);
  ctx.fillRect(tx + 17, towerTop - 13, 1, 1);
}

function drawFireworksNYE(ctx: CanvasRenderingContext2D, frame: number) {
  const d = new Date();
  // NYE Dec 31 after 21:00 OR Jan 1 before 01:00
  const isNYE = (d.getMonth() === 11 && d.getDate() === 31 && d.getHours() >= 21) ||
                (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() < 1);
  if (!isNYE) return;
  const colors = ["#ff4060", "#ffde3c", "#39ff14", "#00f5ff", "#b464ff"];
  for (let b = 0; b < 3; b++) {
    const burstCycle = 180;
    const burstSeed = Math.floor((frame + b * 60) / burstCycle);
    const burstPhase = (frame + b * 60) % burstCycle;
    if (burstPhase > 90) continue;
    const cx = ((burstSeed * 173 + b * 89) % (PIXEL_W - 80)) + 40;
    const cy = 30 + ((burstSeed * 41) % 50);
    const t = burstPhase / 90;
    const color = colors[(burstSeed + b) % colors.length];
    const r = t * 22;
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r + t * t * 6;
      const alpha = (1 - t);
      ctx.fillStyle = color.replace(")", `,${alpha.toFixed(2)})`).replace("#", "rgba(").replace(/^(rgba\()(.)(.)(.)(.)(.)(.)$/, "$1$2$3,$4$5,$6$7");
      // simpler: skip alpha mixing; use plain color
      ctx.fillStyle = color;
      if (alpha > 0.4) ctx.fillRect(Math.floor(px), Math.floor(py), 1, 1);
    }
  }
}

function drawSelectedSpotlight(
  ctx: CanvasRenderingContext2D,
  selectedKey: string | null,
  hits: ShipHit[]
) {
  if (!selectedKey) return;
  // Only spotlight if selection came from a boat click (not a building click).
  const hit = hits.find((h) => h.key === selectedKey);
  if (!hit) return;
  // Dim everything outside a circular spotlight around hit.
  const cx = hit.x + hit.w / 2;
  const cy = hit.y + hit.h / 2;
  const r = 60;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  // Draw dim layer with a circular hole.
  ctx.beginPath();
  ctx.rect(0, 0, PIXEL_W, PIXEL_H);
  ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
  ctx.fill("evenodd");
  // Glow ring around selected
  ctx.strokeStyle = "rgba(255,233,168,0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawTreasureChest(ctx: CanvasRenderingContext2D, frame: number) {
  // Very rare hidden treasure chest near seabed.
  const seed = Math.floor(frame / 18000);
  if (seed % 7 !== 0) return;
  const x = 90;
  const y = PIXEL_H - 18;
  ctx.fillStyle = "#5a3a1c";
  ctx.fillRect(x, y, 9, 5);
  ctx.fillStyle = "#a08038";
  ctx.fillRect(x, y, 9, 1);
  ctx.fillRect(x, y + 3, 9, 1);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x + 4, y + 2, 1, 1);
  // Sparkle
  if ((frame % 60) < 30) {
    ctx.fillStyle = "rgba(255,239,200,0.9)";
    ctx.fillRect(x + 8, y - 2, 1, 1);
  }
  scenicHits.push({
    key: "treasure",
    x: x - 1,
    y: y - 1,
    w: 11,
    h: 7,
    label: "Treasure",
    lines: ["sunken treasure", "X marks the spot"]
  });
}

function drawCrabs(ctx: CanvasRenderingContext2D, frame: number) {
  // Two crabs scuttling along TOP of seawall stone capstone.
  for (let i = 0; i < 2; i++) {
    const span = 80;
    const phase = (frame * 0.25 + i * 200) % (span * 2);
    const dx = phase < span ? phase : span * 2 - phase;
    const x = 60 + i * 280 + Math.floor(dx);
    const y = ZONE.seawallTop + 1; // sits on the stone top
    // Body
    ctx.fillStyle = "#c97a72";
    ctx.fillRect(x, y, 3, 1);
    // Legs (alternate)
    const legPhase = Math.floor(frame / 5) % 2;
    ctx.fillStyle = "#7a3a30";
    if (legPhase === 0) {
      ctx.fillRect(x - 1, y + 1, 1, 1);
      ctx.fillRect(x + 3, y + 1, 1, 1);
    } else {
      ctx.fillRect(x, y + 1, 1, 1);
      ctx.fillRect(x + 2, y + 1, 1, 1);
    }
    // Claws (tucked tight, no overshoot above)
    ctx.fillStyle = "#c97a72";
    ctx.fillRect(x - 1, y, 1, 1);
    ctx.fillRect(x + 3, y, 1, 1);
  }
}

function drawUmbrellas(
  ctx: CanvasRenderingContext2D,
  weather: import("../types").WeatherKind,
  frame: number
) {
  if (weather !== "rain" && weather !== "storm") return;
  // Add 3 figures w/ umbrellas walking the seawall.
  for (let i = 0; i < 3; i++) {
    const span = PIXEL_W - 80;
    const phase = (frame * 0.15 + i * 200) % (span * 2);
    const dx = phase < span ? phase : span * 2 - phase;
    const x = 40 + Math.floor(dx);
    const y = ZONE.seawallTop;
    // Figure
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x, y - 4, 2, 4);
    // Umbrella dome
    const colors = ["#e25c66", "#3a5a78", "#5fa371"];
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x - 2, y - 8, 6, 2);
    ctx.fillRect(x - 1, y - 9, 4, 1);
    // Handle
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x + 1, y - 6, 1, 2);
  }
}

function drawSailorsUnloading(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  // Pick 2 boat positions, draw sailor figure on seawall above each w/ crate stack.
  for (let i = 0; i < 2; i++) {
    const b = front[i * 2];
    if (!b) continue;
    const cx = b.x + Math.floor(b.width * 0.5);
    const y = ZONE.seawallTop;
    // Sailor
    const bob = Math.floor(frame / 12) % 2;
    ctx.fillStyle = "#3a5a78";
    ctx.fillRect(cx, y - 4 - bob, 2, 3);
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(cx, y - 6 - bob, 2, 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cx, y - 7 - bob, 2, 1);
    // Crate stack on seawall (3 crates)
    ctx.fillStyle = "#8a5a2c";
    ctx.fillRect(cx + 3, y - 3, 4, 3);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(cx + 3, y - 3, 4, 1);
    ctx.fillStyle = "#8a5a2c";
    ctx.fillRect(cx + 4, y - 6, 3, 3);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(cx + 4, y - 6, 3, 1);
  }
}

function drawHeatShimmerOnPalazzo(
  ctx: CanvasRenderingContext2D,
  running: number,
  frame: number
) {
  if (running < 3) return;
  const px = PIXEL_W - 92;
  const pw = 86;
  const py = 130;
  const ph = ZONE.seawallTop - py;
  // Wavy heat distortion overlay
  for (let dy = 0; dy < ph; dy++) {
    const wave = Math.sin((dy + frame * 0.2) * 0.5) * 1.5;
    const alpha = 0.05 * (running / 10);
    ctx.fillStyle = `rgba(255,200,150,${alpha.toFixed(3)})`;
    ctx.fillRect(px + wave, py + dy, pw, 1);
  }
}

function drawHolidayDecor(ctx: CanvasRenderingContext2D, frame: number) {
  const d = new Date();
  const m = d.getMonth();
  const day = d.getDate();
  // Christmas (December)
  if (m === 11) {
    // Snow particles
    for (let i = 0; i < 120; i++) {
      const x = (i * 47 + frame * 0.8) % PIXEL_W;
      const y = (i * 19 + frame * 1.4) % PIXEL_H;
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillRect(x, y, 1, 1);
    }
    // Reindeer flying across sky once per cycle
    const phase = (frame * 0.6) % (PIXEL_W + 80);
    const rx = phase - 40;
    if (rx > -30 && rx < PIXEL_W + 20) {
      ctx.fillStyle = "#ff4060";
      ctx.fillRect(Math.floor(rx), 40, 1, 1);
      ctx.fillStyle = "#8a5a2c";
      ctx.fillRect(Math.floor(rx) + 1, 40, 4, 2);
      ctx.fillRect(Math.floor(rx) + 5, 39, 3, 1);
    }
  }
  // Halloween
  if (m === 9 && day === 31) {
    const ghostX = (frame * 0.5) % (PIXEL_W + 40) - 20;
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillRect(Math.floor(ghostX), 100, 6, 6);
    ctx.fillStyle = "#241a10";
    ctx.fillRect(Math.floor(ghostX) + 1, 102, 1, 1);
    ctx.fillRect(Math.floor(ghostX) + 4, 102, 1, 1);
  }
}

function drawCRTOverlay(ctx: CanvasRenderingContext2D) {
  // Scanlines
  for (let y = 0; y < PIXEL_H; y += 2) {
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, y, PIXEL_W, 1);
  }
  // Slight tint
  ctx.fillStyle = "rgba(0,255,150,0.04)";
  ctx.fillRect(0, 0, PIXEL_W, PIXEL_H);
  // Curved corner mask (top-left + top-right + bottom-left + bottom-right)
  ctx.fillStyle = "#000";
  const cornerR = 14;
  for (let y = 0; y < cornerR; y++) {
    const x = cornerR - Math.floor(Math.sqrt(cornerR * cornerR - (cornerR - y) * (cornerR - y)));
    if (x <= 0) continue;
    ctx.fillRect(0, y, x, 1);
    ctx.fillRect(PIXEL_W - x, y, x, 1);
    ctx.fillRect(0, PIXEL_H - 1 - y, x, 1);
    ctx.fillRect(PIXEL_W - x, PIXEL_H - 1 - y, x, 1);
  }
  // CRT label
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(57,255,20,0.5)";
  ctx.fillText("CRT", 6, PIXEL_H - 18);
}

function drawMiniMap(
  ctx: CanvasRenderingContext2D,
  buildings: Building[],
  hits: ShipHit[],
  containers: number
) {
  // Top-left mini-map overview (60x16).
  const mx = 6;
  const my = 18;
  const mw = 80;
  const mh = 14;
  ctx.fillStyle = "rgba(20,12,40,0.75)";
  ctx.fillRect(mx, my, mw, mh);
  ctx.fillStyle = "rgba(255,233,168,0.6)";
  ctx.fillRect(mx, my, mw, 1);
  ctx.fillRect(mx, my + mh - 1, mw, 1);
  // Buildings = thin lines
  const front = buildings.filter((b) => !b.back);
  for (const b of front) {
    const fx = mx + Math.floor((b.x / PIXEL_W) * mw);
    const fw = Math.max(1, Math.floor((b.width / PIXEL_W) * mw));
    const fh = Math.max(2, Math.floor((b.height / 80) * 6));
    ctx.fillStyle = "rgba(234,210,179,0.7)";
    ctx.fillRect(fx, my + mh - 2 - fh, fw, fh);
  }
  // Palazzo
  ctx.fillStyle = "#a64a36";
  ctx.fillRect(mx + mw - 8, my + mh - 8, 6, 6);
  // Boats = colored dots
  for (const h of hits) {
    const bx = mx + Math.floor(((h.x + h.w / 2) / PIXEL_W) * mw);
    const by = my + mh - 2;
    ctx.fillStyle = "#39ff14";
    ctx.fillRect(bx, by, 1, 1);
  }
  // Counter
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#fffbe6";
  ctx.fillText(`map ${containers}c ${hits.length}b`, mx + 2, my + 2);
}

function drawVignette(ctx: CanvasRenderingContext2D) {
  // Soft dark vignette around canvas edges for cinematic feel.
  const grad = ctx.createRadialGradient(
    PIXEL_W / 2, PIXEL_H / 2, PIXEL_W / 3,
    PIXEL_W / 2, PIXEL_H / 2, PIXEL_W / 1.4
  );
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PIXEL_W, PIXEL_H);
}

function drawSailAnims(ctx: CanvasRenderingContext2D) {
  const now = performance.now();
  for (let i = sailAnims.length - 1; i >= 0; i--) {
    if (now > sailAnims[i].startT + sailAnims[i].duration) {
      sailAnims.splice(i, 1);
    }
  }
  for (const a of sailAnims) {
    const t = Math.max(0, Math.min(1, (now - a.startT) / a.duration));
    const x = a.startX + (a.endX - a.startX) * t;
    const y = a.y + Math.sin(t * Math.PI * 4) * 0.6;
    // For sail-out: explosion at start, then smoke trail receding
    if (a.kind === "out" && t < 0.18) {
      // Boom!
      const ex = a.startX;
      const ey = a.y;
      const ringR = t * 30;
      ctx.strokeStyle = `rgba(255,150,40,${(1 - t * 5).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ex, ey, ringR, 0, Math.PI * 2);
      ctx.stroke();
      // Flame particles
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        const r = 3 + t * 18;
        ctx.fillStyle = k % 2 === 0 ? "#ff8c28" : "#ffde3c";
        ctx.fillRect(Math.floor(ex + Math.cos(ang) * r), Math.floor(ey + Math.sin(ang) * r), 1, 1);
      }
      continue;
    }
    ctx.fillStyle = a.hull;
    ctx.fillRect(Math.floor(x), Math.floor(y), 14, 3);
    ctx.fillStyle = darken(a.hull, 0.3);
    ctx.fillRect(Math.floor(x), Math.floor(y) + 2, 14, 1);
    ctx.fillStyle = "#cfd4d4";
    ctx.fillRect(Math.floor(x) + 4, Math.floor(y) - 2, 5, 2);
    ctx.fillStyle = "#241a10";
    ctx.fillRect(Math.floor(x) + 11, Math.floor(y) - 2, 1, 2);
    ctx.fillStyle = "rgba(218,218,228,0.6)";
    ctx.fillRect(Math.floor(x) + 11, Math.floor(y) - 4, 2, 1);
    const dir = a.kind === "in" ? -1 : 1;
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = `rgba(255,255,255,${(0.4 - k * 0.07).toFixed(2)})`;
      ctx.fillRect(Math.floor(x) + (dir > 0 ? 14 : -1) + dir * k * 3, Math.floor(y) + 1, 2, 1);
    }
    if (a.kind === "in" && t < 0.6) {
      ctx.fillStyle = "#39ff14";
      ctx.fillRect(Math.floor(x) + 6, Math.floor(y) - 6, 3, 2);
    }
  }
}

function drawTicker(ctx: CanvasRenderingContext2D, events: DockerEvent[]) {
  if (!events || events.length === 0) return;
  // Build a single scrolling line across bottom of canvas.
  const items = events
    .slice(0, 12)
    .map((e) => `${e.action} ${e.name || e.image || e.id.slice(0, 10)}`)
    .join("  •  ");
  if (!items) return;
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  const fullText = `  •  ${items}  •  `;
  const tw = ctx.measureText(fullText).width;
  const speedPxPerSec = 24;
  const off = (performance.now() * 0.001 * speedPxPerSec) % tw;
  const y = PIXEL_H - 9;
  // BG strip
  ctx.fillStyle = "rgba(20,12,40,0.85)";
  ctx.fillRect(0, y - 1, PIXEL_W, 9);
  ctx.fillStyle = "rgba(255,222,60,0.6)";
  ctx.fillRect(0, y - 1, PIXEL_W, 1);
  // Render text twice for seamless wrap
  ctx.fillStyle = "#ffe9a8";
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y - 1, PIXEL_W, 9);
  ctx.clip();
  ctx.fillText(fullText, -off, y + 1);
  ctx.fillText(fullText, -off + tw, y + 1);
  ctx.restore();
}

function drawWorkersOnSeawall(ctx: CanvasRenderingContext2D, frame: number, buildings: number) {
  const count = Math.min(6, Math.max(2, Math.floor(buildings / 3)));
  for (let i = 0; i < count; i++) {
    const speed = 0.2 + (i % 3) * 0.1; // slower for hover
    const span = PIXEL_W - 40;
    const phase = (frame * speed + i * 100) % (span * 2);
    const dx = phase < span ? phase : span * 2 - phase;
    const x = 20 + Math.floor(dx);
    const y = ZONE.seawallTop;
    drawWorker(ctx, x, y, frame, i);
  }
  // Stationary fishermen at fixed spots, casting lines into water.
  const fishermenAt = [70, 240, 380];
  for (let i = 0; i < fishermenAt.length; i++) {
    drawFisherman(ctx, fishermenAt[i], ZONE.seawallTop, frame, i);
  }
}

function drawFisherman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  idx: number
) {
  const cast = Math.floor(frame / 60) % 2; // periodic cast cycle
  // Legs
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(x, y - 1, 1, 2);
  ctx.fillRect(x + 1, y - 1, 1, 2);
  // Body
  ctx.fillStyle = idx === 0 ? "#3a5a78" : idx === 1 ? "#5a3a3a" : "#3a4a3a";
  ctx.fillRect(x, y - 5, 2, 3);
  // Head
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 7, 2, 2);
  // Hat (wide-brim)
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x - 1, y - 8, 4, 1);
  ctx.fillRect(x, y - 9, 2, 1);
  // Rod
  ctx.fillStyle = "#3a2516";
  const rodAngle = cast === 0 ? -1 : 1;
  for (let r = 1; r <= 6; r++) {
    ctx.fillRect(x + 2 + r, y - 6 + r * rodAngle, 1, 1);
  }
  // Line going down to water
  const rodTipX = x + 8;
  const rodTipY = y - 6 + 6 * rodAngle;
  ctx.strokeStyle = "rgba(36,26,16,0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rodTipX, rodTipY);
  // Sway the line tip with wave
  const tipX = rodTipX + 2 + Math.sin(frame * 0.05 + idx) * 1;
  ctx.lineTo(tipX, ZONE.waterTop + 6);
  ctx.stroke();
  // Bobber on water surface
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(Math.floor(tipX), ZONE.waterTop + 6, 1, 1);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(Math.floor(tipX), ZONE.waterTop + 7, 1, 1);
  // Hit
  scenicHits.push({
    key: `fisherman_${idx}`,
    x: x - 2,
    y: y - 10,
    w: 8,
    h: 11,
    label: "Fisherman",
    lines: ["a patient fisherman", "waiting for nibbles", "rod creaks softly"]
  });
}

function drawWorker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  idx: number
) {
  const bob = Math.floor(frame / 5) % 2;
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x, y - 1, 1, 2);
    ctx.fillRect(x + 1, y - 2, 1, 1);
  } else {
    ctx.fillRect(x, y - 2, 1, 1);
    ctx.fillRect(x + 1, y - 1, 1, 2);
  }
  // Body shirt
  const shirts = [PALETTE.workerShirt, PALETTE.workerRed, PALETTE.workerYellow];
  ctx.fillStyle = shirts[idx % shirts.length];
  ctx.fillRect(x, y - 5 - bob, 2, 3);
  // Head
  ctx.fillStyle = PALETTE.workerSkin;
  ctx.fillRect(x, y - 7 - bob, 2, 2);
  // Hat
  ctx.fillStyle = idx % 2 === 0 ? PALETTE.workerRed : PALETTE.workerYellow;
  ctx.fillRect(x - 1, y - 8 - bob, 4, 1);
  // Box carry
  if (idx % 2 === 1) {
    ctx.fillStyle = "#8a5a2c";
    ctx.fillRect(x + 2, y - 4 - bob, 3, 3);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(x + 2, y - 4 - bob, 3, 1);
  }
}

export function drawScenicTooltip(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  hit: ScenicHit
) {
  const lines = hit.lines;
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  const w = Math.max(...lines.map((l) => Math.ceil(ctx.measureText(l).width))) + 8;
  const h = lines.length * 7 + 6;
  let x = Math.floor(px) + 6;
  let y = Math.floor(py) - h - 4;
  if (x + w > PIXEL_W - 2) x = Math.floor(px) - w - 6;
  if (y < 2) y = Math.floor(py) + 8;
  ctx.fillStyle = "rgba(36,26,16,0.9)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x + 2, y + 2, 3, 1);
  ctx.fillStyle = "#fffbe6";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x + 7, y + 3 + i * 7);
  }
}

export function drawTooltip(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  conn: Conn
) {
  const lines = [`port ${conn.port}${conn.framework ? "  " + conn.framework : ""}`];
  if (conn.project) {
    lines.push(conn.project.length > 48 ? conn.project.slice(0, 47) + "…" : conn.project);
  }
  if (!conn.framework && conn.service) lines.push(`port hint  ${conn.service}`);
  lines.push(
    `${conn.proto}${conn.ipv6 ? "6" : ""}  ${conn.state}`,
    `${conn.process}${conn.pid != null ? "  pid " + conn.pid : ""}`,
    conn.local
  );
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  const w = Math.max(
    ...lines.map((l) => Math.ceil(ctx.measureText(l).width))
  ) + 8;
  const h = lines.length * 7 + 6;
  let x = Math.floor(px) + 6;
  let y = Math.floor(py) - h - 4;
  if (x + w > PIXEL_W - 2) x = Math.floor(px) - w - 6;
  if (y < 2) y = Math.floor(py) + 8;
  ctx.fillStyle = "rgba(36,26,16,0.85)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#ffe9a8";
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
  ctx.fillStyle = "#fffbe6";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x + 4, y + 3 + i * 7);
  }
}

function drawBubbles(ctx: CanvasRenderingContext2D, bubbles: ActiveBubble[]) {
  if (bubbles.length === 0) return;
  const b = bubbles[bubbles.length - 1];
  const ttl = Math.max(0, (b.expires - performance.now()) / 2400);
  if (ttl <= 0) return;
  const alpha = ttl < 0.2 ? ttl * 5 : ttl > 0.8 ? (1 - ttl) * 5 : 1;
  ctx.font = "6px monospace";
  ctx.textBaseline = "top";
  const text = b.text;
  const tw = Math.min(PIXEL_W - 220, ctx.measureText(text).width + 18);
  const x = Math.floor((PIXEL_W - tw) / 2);
  const y = 22;
  ctx.fillStyle = `rgba(36,26,16,${(0.82 * alpha).toFixed(2)})`;
  ctx.fillRect(x, y, tw, 11);
  ctx.fillStyle = b.color;
  ctx.fillRect(x, y, 3, 11);
  ctx.fillStyle = `rgba(255,233,168,${(0.9 * alpha).toFixed(2)})`;
  ctx.fillRect(x, y, tw, 1);
  ctx.fillRect(x, y + 10, tw, 1);
  ctx.fillStyle = `rgba(255,251,230,${alpha.toFixed(2)})`;
  ctx.fillText(text, x + 7, y + 3);
}

function drawHud(
  ctx: CanvasRenderingContext2D,
  listen: number,
  estab: number,
  containers: number
) {
  ctx.fillStyle = "rgba(36,26,16,0.55)";
  ctx.fillRect(4, 4, 200, 12);
  ctx.fillStyle = "#fffbe6";
  ctx.font = "6px monospace";
  ctx.textBaseline = "top";
  ctx.fillText(
    `Port Harbour  listen=${listen}  estab=${estab}  containers=${containers}`,
    8,
    7
  );
}

export function actionColor(action: string): string {
  switch (action) {
    case "start":
    case "create":
      return "#5fa371";
    case "die":
    case "stop":
    case "kill":
      return "#c97a72";
    case "pause":
      return "#e8c25a";
    case "pull":
      return "#7ec5d8";
    default:
      return "#9b8fc4";
  }
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}
