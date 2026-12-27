import type { Conn, DockerContainer, DockerEvent, DockerImage, ThemeKind, WeatherKind } from "../types";
import type { Fleet } from "./berths";
import { drawBoats, type Look } from "./boats";
import { drawBridge, drawBunting, drawLovers } from "./bridge";
import { addBuildingHits } from "./buildings";
import { drawCats } from "./cats";
import { drawConstructionCranes } from "./cranes";
import type { SkyPalette, TimeOfDay } from "./daylight";
import { drawDockerShips, drawTicker } from "./dockerEvents";
import { clearScenicHits } from "./hits";
import { drawImagesOnHorizon } from "./horizon";
import { inLight } from "./light";
import { drawLighthouse } from "./lighthouse";
import { drawBat, drawOwl } from "./nightAnimals";
import { drawFireworks, drawHolidayDecor, drawPirateFlag, drawUFO } from "./occasions";
import { drawHeatShimmer, drawPalazzoLife } from "./palazzo";
import { SKY_TOP } from "./palette";
import { drawChildren, drawMailman, drawOldManAndPigeons, drawSailors, drawUmbrellas, drawWorkers } from "./people";
import { drawPortMaster } from "./portMaster";
import { drawQuayside } from "./quay";
import { drawCrabs, drawDolly } from "./quayAnimals";
import { drawFlags, drawJukebox } from "./quayLife";
import { drawCrt } from "./screen";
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
import { type Building, ownerOf } from "./skyline";
import { drawBackChimneySmoke, drawChimneySmoke } from "./smoke";
import { drawHeatMap, drawSparklines } from "./traffic";
import type { ShipHit } from "./vessel";
import { drawMoonShimmer, drawWaterLife } from "./water";
import { drawRainPuddles, drawWeather } from "./weather";
import { isAwaited, wordForEmpty } from "./words";

interface SceneState extends Required<Fleet>, Look {
  buildings: Building[];
  clients: ReadonlyMap<Conn, number>;
  selectedKey: string | null;
  /** Counts up by at most 30 a second. */
  frame: number;
  still: boolean;
  tod: TimeOfDay;
  runningContainers: DockerContainer[];
  images: DockerImage[];
  sky: SkyPalette;
  theme: ThemeKind;
  tickerEvents: DockerEvent[];
  weather: WeatherKind;
  heatMap: boolean;
  crtMode: boolean;
  musicOn: boolean;
  jukeboxSeen: boolean;
  skyLayer: HTMLCanvasElement;
  townLayer: HTMLCanvasElement;
  quayLayer: HTMLCanvasElement;
  waterLayer: HTMLCanvasElement;
}

/** Draws a frame, each part over the ones before it. Returns where the vessels and the empty berths are. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  s: SceneState
): ShipHit[] {
  const { frame, still, sky, tod, weather } = s;
  const front = s.buildings.filter((b) => !b.back);
  const back = s.buildings.filter((b) => b.back);
  const lit = inLight(sky);

  clearScenicHits();
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.translate(0, -SKY_TOP);

  // The town, down to the quay
  ctx.drawImage(s.skyLayer, 0, SKY_TOP);
  drawStarsOverlay(ctx, frame, sky);
  drawClouds(ctx, frame, sky);
  ctx.drawImage(s.townLayer, 0, SKY_TOP);
  drawBackChimneySmoke(ctx, back, frame);
  drawBridge(ctx, front, still, lit);
  drawChimneySmoke(ctx, front, frame);
  addBuildingHits(front);
  drawConstructionCranes(ctx, front, still, lit);
  drawPortMaster(ctx, front, frame, still, isAwaited(wordForEmpty(s.expected)));
  drawFlags(ctx, frame, lit);
  drawMailman(ctx, frame);
  drawPalazzoLife(ctx, s.runningContainers, frame);
  ctx.drawImage(s.quayLayer, 0, SKY_TOP);
  drawQuayside(ctx, frame, tod, s.theme, lit);

  // The water
  ctx.drawImage(s.waterLayer, 0, SKY_TOP);
  drawWaterLife(ctx, frame, sky);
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
  drawCats(ctx, front, new Set(s.listenConns.map(ownerOf)).size, frame);
  drawOwl(ctx, front, frame, tod);
  drawBat(ctx, frame, tod);
  drawJukebox(ctx, frame, s.musicOn, s.jukeboxSeen);
  drawSubmarine(ctx, frame);
  drawBunting(ctx, front, lit);
  drawOldManAndPigeons(ctx, frame);
  drawLovers(ctx, front, frame, tod);
  drawChildren(ctx, frame);
  drawSeaSerpent(ctx, frame);
  drawWhale(ctx, frame);
  drawMermaid(ctx, frame, tod);

  // The vessels, with nothing that swims, drifts or runs along the edge of the water in front of them
  drawTicker(ctx, s.tickerEvents, still);
  const ships = drawBoats(ctx, front, s.clients, s.selectedKey, frame, tod, s);

  // The sky and the weather
  drawNightSky(ctx, frame, tod, sky);
  drawUFO(ctx, frame);
  drawHolidayDecor(ctx, frame);
  drawWeather(ctx, frame, weather, sky, still);
  drawHeatShimmer(ctx, s.runningContainers.length, frame);

  // What the harbour knows about its ports
  if (s.heatMap) drawHeatMap(ctx, s.clients, front, frame);
  drawSparklines(ctx, s.selectedKey, ships, s.tickerEvents.length > 0);

  // Special days, then effects over the whole picture
  drawPirateFlag(ctx, front, lit);
  drawFireworks(ctx, frame);
  if (s.crtMode) drawCrt(ctx);

  ctx.restore();
  return ships;
}
