import type { ExpectedPort } from "../../../src/expected";
import type { Conn, DockerContainer, DockerEvent, DockerImage, ThemeKind, WeatherKind } from "../types";
import { drawBoats } from "./boats";
import { drawBridge, drawBunting, drawLovers } from "./bridge";
import { addBuildingHits } from "./buildings";
import { drawSmudge, drawSpotty, drawTigger } from "./cats";
import { drawConstructionCranes } from "./cranes";
import type { SkyPalette, TimeOfDay } from "./daylight";
import { type DockerNotice, drawDockerNotice, drawDockerShips, drawTicker } from "./dockerEvents";
import { clearScenicHits } from "./hits";
import { drawImagesOnHorizon } from "./horizon";
import { drawCounts, drawMiniMap, layOutCounts } from "./hud";
import { drawLighthouse } from "./lighthouse";
import { drawBat, drawOwl } from "./nightAnimals";
import { drawFireworks, drawHolidayDecor, drawPirateFlag, drawUFO } from "./occasions";
import { drawHeatShimmer, drawPalazzo } from "./palazzo";
import { PIXEL_H, PIXEL_W } from "./palette";
import { drawChildren, drawMailman, drawOldManAndPigeons, drawSailors, drawUmbrellas, drawWorkers } from "./people";
import { signalOf } from "./pilot";
import { drawPortMaster } from "./portMaster";
import { drawQuay } from "./quay";
import { drawCrabs, drawDolly } from "./quayAnimals";
import { drawFlags, drawJukebox } from "./quayLife";
import { drawCrt, drawSpotlight, drawVignette } from "./screen";
import { drawSeaLife } from "./seaLife";
import {
  drawMermaid,
  drawMessageInBottle,
  drawSeaSerpent,
  drawSubmarine,
  drawTreasureChest,
  drawWhale
} from "./seaSights";
import { drawClouds, drawNightSky, drawStarsOverlay } from "./sky";
import type { Building } from "./skyline";
import { drawBackChimneySmoke, drawChimneySmoke } from "./smoke";
import type { TooltipColors } from "./tooltips";
import { drawHeatMap, drawNetworkGraph, drawSparklines } from "./traffic";
import type { ShipHit, VesselHit } from "./vessel";
import { drawMoonShimmer, drawWaterAndReflection } from "./water";
import { drawRainPuddles, drawWeather } from "./weather";

interface SceneState {
  buildings: Building[];
  listenConns: Conn[];
  expected: readonly ExpectedPort[];
  /** The listeners that Docker names a container for. */
  published: ReadonlyMap<Conn, unknown>;
  clients: ReadonlyMap<Conn, number>;
  total: string;
  runningContainers: DockerContainer[];
  stoppedContainers: DockerContainer[];
  images: DockerImage[];
  selectedKey: string | null;
  /** Counts up by at most 30 a second. */
  frame: number;
  /** Whether nothing may move by itself. Then `frame` does not count up. */
  still: boolean;
  sky: SkyPalette;
  theme: ThemeKind;
  tod: TimeOfDay;
  tickerEvents: DockerEvent[];
  dockerNotice: DockerNotice | null;
  weather: WeatherKind;
  heatMap: boolean;
  networkGraph: boolean;
  boatSpotlight: boolean;
  crtMode: boolean;
  musicOn: boolean;
  jukeboxSeen: boolean;
  /** What a high-contrast theme asks for. */
  colors?: TooltipColors;
  /** Where the part of the harbour in view begins. The counts and the small map go along with it. */
  left: number;
  /** How far no button covers that part. */
  room: number;
  bgCache: HTMLCanvasElement;
  buildingsCache: HTMLCanvasElement;
}

/** Draws a frame, each part over the ones before it. Returns where the vessels and the empty berths are. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  s: SceneState
): ShipHit[] {
  const { frame, still, sky, tod, weather } = s;
  const front = s.buildings.filter((b) => !b.back);
  const back = s.buildings.filter((b) => b.back);

  clearScenicHits();
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.scale(canvas.width / PIXEL_W, canvas.height / PIXEL_H);

  // The town, down to the quay
  ctx.drawImage(s.bgCache, 0, 0, PIXEL_W, PIXEL_H);
  drawStarsOverlay(ctx, frame, sky);
  drawClouds(ctx, frame, sky);
  ctx.drawImage(s.buildingsCache, 0, 0, PIXEL_W, PIXEL_H);
  drawBackChimneySmoke(ctx, back, frame);
  drawBridge(ctx, front, still);
  drawChimneySmoke(ctx, front, frame);
  addBuildingHits(front);
  drawConstructionCranes(ctx, front, still);
  drawPortMaster(ctx, front, frame, still, signalOf(s.expected) !== undefined);
  drawFlags(ctx, frame);
  drawMailman(ctx, frame);
  drawSpotty(ctx, front, frame);
  drawPalazzo(ctx, s.runningContainers, s.stoppedContainers, frame);
  drawQuay(ctx, front, frame, sky, tod, s.theme);

  // The water
  drawWaterAndReflection(ctx, frame, sky);
  drawLighthouse(ctx, frame, tod);
  drawImagesOnHorizon(ctx, s.images, frame);
  drawMessageInBottle(ctx, frame);
  drawDockerShips(ctx, still);

  // Life on the quay, at sea and on the roofs
  drawWorkers(ctx, frame, front.length);
  drawDolly(ctx, frame);
  drawSeaLife(ctx, frame, tod);
  drawTreasureChest(ctx, frame);
  drawCrabs(ctx, frame);
  drawMoonShimmer(ctx, sky, frame);
  drawRainPuddles(ctx, weather);
  drawUmbrellas(ctx, weather, frame);
  drawSailors(ctx, front, frame);
  drawTigger(ctx, front, frame);
  drawOwl(ctx, front, frame, tod);
  drawBat(ctx, frame, tod);
  drawJukebox(ctx, frame, s.musicOn, s.jukeboxSeen);
  drawSmudge(ctx, front, frame);
  drawSubmarine(ctx, frame);
  drawBunting(ctx, front);
  drawOldManAndPigeons(ctx, frame);
  drawLovers(ctx, front, frame, tod);
  drawChildren(ctx, frame);
  drawSeaSerpent(ctx, frame);
  drawWhale(ctx, frame);
  drawMermaid(ctx, frame, tod);

  // The vessels, with nothing that swims or drifts in front of them
  const ships = drawBoats(ctx, front, s.clients, s.selectedKey, frame, tod, s.listenConns, s.expected, s.colors, s.published);
  const vessels = ships.filter((hit): hit is VesselHit => hit.conn !== undefined);

  // The sky and the weather
  drawNightSky(ctx, frame, tod);
  drawUFO(ctx, frame);
  drawHolidayDecor(ctx, frame);
  drawWeather(ctx, frame, weather, sky, still);
  drawHeatShimmer(ctx, s.runningContainers.length, frame);

  // What the harbour knows about its ports
  if (s.heatMap) drawHeatMap(ctx, s.clients, front, frame);
  if (s.networkGraph) drawNetworkGraph(ctx, vessels, s.clients, frame);
  drawSparklines(ctx, s.selectedKey, ships);

  // Special days, then effects over the whole picture
  drawPirateFlag(ctx, front);
  drawFireworks(ctx, frame);
  if (s.boatSpotlight) drawSpotlight(ctx, s.selectedKey, ships);
  drawVignette(ctx);
  if (s.crtMode) drawCrt(ctx);

  // The heads-up display. The small map can be anywhere from left to right, and so nothing stands beside it.
  const counts = layOutCounts(s.room, s.listenConns.length, s.total, s.runningContainers.length, s.expected);
  drawMiniMap(ctx, s.left, counts, front, vessels, s.runningContainers.length);
  drawTicker(ctx, s.tickerEvents, still);
  if (s.dockerNotice) drawDockerNotice(ctx, s.dockerNotice, counts.height + 22, still);
  drawCounts(ctx, s.left, counts);

  ctx.restore();
  return ships;
}
