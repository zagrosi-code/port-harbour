import { LANTERN } from "./beam";
import { addScenicHit } from "./hits";
import { PALAZZO_ROOF } from "./palazzo";
import { townEnd } from "./palette";
import type { Point } from "./pointer";
import { FLAG_W, flagPoles } from "./quayLife";
import { bellTower, type Building, TOWER_W } from "./skyline";

interface Cat {
  key: string;
  coat: string;
  marks: string;
  eyes: string;
  /** How many frames its tail stays on one side */
  wag: number;
  lines: string[];
}

const SPOTTY: Cat = {
  key: "spotty", coat: "#fffaf2", marks: "#1a1410", eyes: "#8fce5a", wag: 16,
  lines: ["Spotty the rooftop cat", "watches over harbour", "tail wag: contented"]
};
const TIGGER: Cat = { key: "tigger", coat: "#e88c3a", marks: "#a44818", eyes: "#ffde3c", wag: 20, lines: ["Tigger the orange cat", "nemesis of Spotty"] };
const SMUDGE: Cat = { key: "smudge", coat: "#7a7a82", marks: "#4a4a52", eyes: "#ffde3c", wag: 24, lines: ["Smudge the grey tabby", "third of the harbour cats"] };

/** Half of a cat with its tail, and a little air */
const CAT_REACH = 9;
/** Half of the lighthouse where the roofs are */
const LIGHTHOUSE_REACH = 9;

/** The cats on the roofs. Spotty comes to a town of three programs, the others to one of five. */
export function drawCats(ctx: CanvasRenderingContext2D, front: Building[], programs: number, frame: number) {
  if (programs < 3) return;
  const byHeight = [...front].sort((a, b) => b.height - a.height);
  const highest = byHeight.find((b) => !b.isCathedralAnchor);
  const [other, third] = [front[Math.floor(front.length * 0.7)], byHeight[2]];
  // Spotty in the left corner of the highest roof, off its plaque, Tigger in the right corner of another, and Smudge on a third.
  const cats: [Cat, number | undefined][] = [
    [SPOTTY, highest && highest.x + 6], [TIGGER, other && other.x + other.width - 6], [SMUDGE, third && third.x + Math.floor(third.width * 0.3)]
  ];
  const seats: Point[] = [];
  for (const [cat, wish] of programs < 5 ? cats.slice(0, 1) : cats) {
    const seat = seatAt(front, seats, wish);
    seats.push(seat);
    drawCat(ctx, seat, frame, cat);
  }
}

/**
 * Where a cat sits that likes this column best: there, or further right on the next roof where it is clear of the flags, the
 * lighthouse, the bell tower and the other cats. In a town too narrow for that it has gone to the palazzo.
 */
function seatAt(front: Building[], others: Point[], wish = 0): Point {
  const cathedral = front.find((b) => b.isCathedralAnchor);
  const taken = [
    [LANTERN.x - LIGHTHOUSE_REACH, LANTERN.x + LIGHTHOUSE_REACH],
    ...cathedral ? [[bellTower(cathedral).x, bellTower(cathedral).x + TOWER_W]] : [],
    ...flagPoles().map((pole) => [pole, pole + FLAG_W]),
    ...others.map(({ x }) => [x - CAT_REACH, x + CAT_REACH])
  ];
  for (let x = wish; x < townEnd() - CAT_REACH; x++) {
    const house = front.find((b) => x >= b.x && x < b.x + b.width);
    if (house && taken.every(([from, to]) => x + CAT_REACH <= from || x - CAT_REACH >= to)) return { x, y: house.topY - 2 };
  }
  return { x: townEnd() + (1 + 2 * others.length) * (CAT_REACH + 1), y: PALAZZO_ROOF - 1 };
}

function drawCat(ctx: CanvasRenderingContext2D, { x, y }: Point, frame: number, { key, coat, marks, eyes, wag, lines }: Cat) {
  const box = (dx: number, dy: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx, y + dy, w, h);
  };
  // Tail
  box(-5, -2 - Math.floor(frame / wag) % 2, 1, 1, marks);
  box(-4, -1, 1, 1, marks);
  // Body, with its spots or stripes
  box(-3, -2, 5, 2, coat);
  box(2, -3, 2, 2, coat);
  box(-2, -2, 1, 1, marks);
  box(0, -1, 1, 1, marks);
  box(1, -2, 1, 1, marks);
  // Ears and eyes
  box(2, -4, 1, 1, coat);
  box(3, -4, 1, 1, coat);
  box(2, -3, 1, 1, eyes);
  // Legs
  box(-2, 0, 1, 1, coat);
  box(2, 0, 1, 1, coat);
  addScenicHit({ key, x: x - 5, y: y - 5, w: 10, h: 7, lines });
}
