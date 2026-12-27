import type { Letters } from "./lettering";
import type { Bitmap } from "./pixels";

/** The lighthouse whose beam carries the name */
export const LIGHTHOUSE: Bitmap = {
  rows: [
    "......R......", "....RRRRR....", "...RRRRRRR...", "...KYYYYYK...", "...KYCCCYK...", "...KYCCCYK...", "...KYYYYYK...", ".KKKKKKKKKKK.",
    "...WWWWWWw...", "...WWWWWWw...", "...RRRRRRr...", "...RRRRRRr...", "...RRRRRRr...", "...WWWWWWw...", "...WWWWWWw...", "...WWWWWWw...",
    "..RRRRRRRrr..", "..RRRRRRRrr..", "..RRRRRRRrr..", "..WWWWWWWww..", "..WWWKKWWww..", "..WWWKKWWww..", ".SSSSSSSSSSS.", "SSSSSSSSSSSSS"
  ],
  inks: { R: "#e2574a", r: "#a3342e", W: "#fff6e0", w: "#c3b8a2", K: "#5a6880", Y: "#ffd98a", C: "#fffbe6", S: "#3f4d66" }
};

/** Narrow capitals, as they are painted on the names of boats and on the glass of a lantern */
export const LETTERS: Letters = {
  P: ["#####.", "######", "##..##", "##..##", "######", "#####.", "##....", "##....", "##....", "##...."],
  O: [".####.", "######", "##..##", "##..##", "##..##", "##..##", "##..##", "##..##", "######", ".####."],
  R: ["#####.", "######", "##..##", "##..##", "######", "#####.", "##.##.", "##.##.", "##..##", "##..##"],
  T: ["######", "######", "..##..", "..##..", "..##..", "..##..", "..##..", "..##..", "..##..", "..##.."],
  H: ["##..##", "##..##", "##..##", "##..##", "######", "######", "##..##", "##..##", "##..##", "##..##"],
  A: [".####.", "######", "##..##", "##..##", "##..##", "######", "######", "##..##", "##..##", "##..##"],
  B: ["#####.", "######", "##..##", "##..##", "#####.", "#####.", "##..##", "##..##", "######", "#####."],
  U: ["##..##", "##..##", "##..##", "##..##", "##..##", "##..##", "##..##", "##..##", "######", ".####."]
};

/**
 * A beam that leaves the lamp in this row and opens until the edges of the picture cut it off. `A` to `F` are its light,
 * weaker from arc to arc until nothing is left, and the small letters its edge in each of them. An arc ends at each of `steps`.
 */
export function beamRows(width: number, height: number, lamp: number, { slope = 0.2, sink = 0.07, steps = [40, 80, 118, 168, 222, 280] } = {}): string[] {
  return Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => {
    const off = Math.abs(y - lamp - x * sink), reach = 1.5 + x * slope;
    if (off > reach) return ".";
    const step = steps.filter((far) => Math.hypot(x, (y - lamp) * 1.6) >= far).length;
    return (off > reach * 0.82 ? "abcdef" : "ABCDEF")[step] ?? ".";
  }).join(""));
}

/** The colours of the letters in `beamRows`, each as `colorOf` gives that of its token in the theme */
export const beamInks = (colorOf: (token: string) => string) => Object.fromEntries(
  [..."ABCDEFabcdef"].map((step) => [step, colorOf(`--beam-${step === step.toUpperCase() ? "" : "edge-"}${step.toLowerCase()}`)])
);

/** Lays one picture on another. Dots let through what is below. */
export function laid(rows: string[], over: readonly string[], x: number, y: number): string[] {
  return rows.map((row, dy) => [...row].map((letter, dx) => {
    const top = over[dy - y]?.[dx - x] ?? ".";
    return top === "." ? letter : top;
  }).join(""));
}
