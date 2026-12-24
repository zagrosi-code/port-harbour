import { darken, drawPixelText, PALETTE, ZONE } from "./palette";
import { drawPortLabel, drawSelectionRing, type DrawVessel, portFlagColor } from "./vessel";

export const drawTrawler: DrawVessel = (ctx, vessel, timeOfDay) => {
  const { x, y, cx, width, conn, berth, tick } = vessel;
  const hullH = 7;
  const palette = [PALETTE.hullBlue, PALETTE.hullRed, PALETTE.hullGreen];
  const hullColor = palette[berth % palette.length];

  // Hull silhouette: pointed bow on left, slight stern slope on right
  ctx.fillStyle = hullColor;
  ctx.fillRect(x + 4, y, width - 6, hullH - 1);
  ctx.fillRect(x + 2, y + 1, width - 4, hullH - 2);
  ctx.fillRect(x + 1, y + 2, width - 2, hullH - 3);
  ctx.fillRect(x, y + 3, width - 1, hullH - 4);
  // Hull waterline stripe
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + 4, y + 2, width - 8, 1);
  // Dark hull bottom
  ctx.fillStyle = darken(hullColor, 0.4);
  ctx.fillRect(x + 2, y + hullH - 2, width - 4, 1);
  // Bumpers (tires)
  ctx.fillStyle = "#1a1410";
  for (let i = 0; i < 3; i++) {
    const bx = x + 6 + i * Math.floor((width - 12) / 3);
    ctx.fillRect(bx, y + 3, 2, 2);
  }
  // Deck
  ctx.fillStyle = PALETTE.hullDeck;
  ctx.fillRect(x + 5, y - 1, width - 10, 1);
  // Cabin (multi-level: pilot house tall, sleeping bay shorter)
  const cabinW = Math.max(10, Math.floor(width * 0.45));
  const cabinX = x + Math.floor(width * 0.45) - Math.floor(cabinW * 0.3);
  ctx.fillStyle = PALETTE.hullCabin;
  ctx.fillRect(cabinX, y - 5, cabinW, 4);
  ctx.fillStyle = darken(PALETTE.hullCabin, 0.15);
  ctx.fillRect(cabinX, y - 5, 1, 4);
  // Cabin windows
  ctx.fillStyle = PALETTE.window;
  for (let w = 1; w < cabinW - 1; w += 3) {
    ctx.fillRect(cabinX + w, y - 4, 2, 2);
  }
  // Pilot house (taller box)
  const pilotW = Math.max(4, Math.floor(cabinW * 0.4));
  const pilotX = cabinX + Math.floor(cabinW * 0.55);
  ctx.fillStyle = PALETTE.hullCabin;
  ctx.fillRect(pilotX, y - 9, pilotW, 4);
  ctx.fillStyle = PALETTE.window;
  ctx.fillRect(pilotX + 1, y - 8, pilotW - 2, 2);
  // Cabin trim
  ctx.fillStyle = hullColor;
  ctx.fillRect(cabinX - 1, y - 6, cabinW + 2, 1);
  ctx.fillRect(pilotX - 1, y - 10, pilotW + 2, 1);
  // Mast + rigging
  const mastX = pilotX + Math.floor(pilotW / 2);
  ctx.fillStyle = PALETTE.mast;
  ctx.fillRect(mastX, y - 16, 1, 7);
  // Rigging lines
  ctx.strokeStyle = "rgba(36,26,16,0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mastX, y - 14);
  ctx.lineTo(x + 6, y - 2);
  ctx.moveTo(mastX, y - 14);
  ctx.lineTo(x + width - 4, y - 2);
  ctx.stroke();
  // Flag (pennant flaps in wind). Boats 0 and 3 fly Kurdistan flag.
  const flapPhase = Math.sin(tick * 0.15 + cx) * 0.5 + 0.5;
  const flagWidth = 3 + Math.round(flapPhase * 2);
  const isKurdish = berth === 0 || berth === 3;
  if (isKurdish) {
    // 3-stripe Kurdish flag (red/white/green) + tiny yellow sun
    ctx.fillStyle = "#e25c66";
    ctx.fillRect(mastX + 1, y - 16, flagWidth, 1);
    ctx.fillStyle = "#f0f0f0";
    ctx.fillRect(mastX + 1, y - 15, flagWidth, 1);
    ctx.fillStyle = "#5fa371";
    ctx.fillRect(mastX + 1, y - 14, flagWidth, 1);
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(mastX + 1 + Math.floor(flagWidth / 2), y - 15, 1, 1);
  } else {
    ctx.fillStyle = portFlagColor(conn.port);
    ctx.fillRect(mastX + 1, y - 16, flagWidth, 2);
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.fillRect(mastX + flagWidth, y - 15, 1, 1);
  }
  // Boat name (short) painted on hull side
  const boatName = conn.process.slice(0, 6).toUpperCase();
  drawPixelText(ctx, boatName, x + 4, y + hullH - 2, "rgba(255,255,255,0.4)");
  // Mast lantern lit at night/dusk
  if (timeOfDay === "night" || timeOfDay === "dusk" || timeOfDay === "dawn") {
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(mastX, y - 11, 1, 1);
    ctx.fillStyle = "rgba(255,222,60,0.3)";
    ctx.fillRect(mastX - 1, y - 12, 3, 3);
  }
  drawSelectionRing(ctx, vessel, hullH + 18);
  // Rope from stern to seawall bollard
  ctx.strokeStyle = PALETTE.ropeColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + width - 2, y + 2);
  ctx.lineTo(x + width + 6, ZONE.seawallTop + 3);
  ctx.stroke();
  // Bollard
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x + width + 5, ZONE.seawallTop, 2, 3);
  drawPortLabel(ctx, vessel, y + hullH + 1);
};
