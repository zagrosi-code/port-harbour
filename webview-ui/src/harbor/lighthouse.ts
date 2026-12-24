import { addScenicHit } from "./hits";
import { type TimeOfDay, ZONE } from "./palette";

export function drawLighthouse(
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
    addScenicHit({
      key: "parrot",
      x: kx - 3,
      y: ky - 8,
      w: 4,
      h: 4,
      label: "Parrot",
      lines: ["the keeper's parrot", "squawks at gulls"]
    });
  }
  addScenicHit({
    key: "keeper",
    x: kx - 2,
    y: ky - 7,
    w: 7,
    h: 9,
    label: "Lighthouse keeper",
    lines: ["faithful keeper of the lamp", "waves to passing ships"]
  });
  addScenicHit({
    key: "lighthouse",
    x: cx - 5,
    y: topY - 12,
    w: 12,
    h: towerH + 14,
    label: "Lighthouse",
    lines: ["beacon on rocky isle", "beam sweeps the harbour"]
  });
}
