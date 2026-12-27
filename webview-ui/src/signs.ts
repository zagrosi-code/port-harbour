import type { Bitmap } from "./pixels";
import type { PortState } from "./state";

// How each state is shown wherever it is told: by a sign and by a word, never by a colour alone.

/** The word beside each sign, which nobody has to learn */
export const STATE_WORDS: Record<PortState, string> = {
  missing: "Missing", starting: "Starting", idle: "Idle", connected: "Connected", taken: "Taken", leftover: "Leftover"
};

/** Stands in for "Missing" at a port whose start is late. */
export const LATE = "Late";

const CONE = ["....L....", "....L....", "...LLL...", "...LCL...", "..LLCLL..", "..LCCCL..", ".LLCCCLL.", ".LLLLLLL.", "LLLLLLLLL"];
const CALM_CONE = ["....L....", "....L....", "...LFL...", "...LFL...", "..LFFFL..", "..LFFFL..", ".LFFFFFL.", ".LFFFFFL.", "LLLLLLLLL"];
const CAN = [".LLLLLLL.", ".LLLLLLL.", ".LLLLLLL.", ".LLCCCLL.", ".LLCCCLL.", ".LLCCCLL.", ".LLLLLLL.", ".LLLLLLL.", ".LLLLLLL."];
const HALF = ["...LLL...", "..LLLddL.", ".LLLLdddL", "LLLLLdddL", "LLLLLdddL", "LLLLLdddL", ".LLLLdddL", "..LLLddL.", "...LLL..."];
const DIAMOND = ["....L....", "...LLY...", "..LLLYY..", ".LLLLYYY.", "LLLLLYYYY", ".LLLLYYY.", "..LLLYY..", "...LLY...", "....L...."];
const RING = ["..LLLLL..", ".LLLLLLL.", "LLLdddLLL", "LLdddddLL", "LLdddddLL", "LLdddddLL", "LLLdddLLL", ".LLLLLLL.", "..LLLLL.."];

/**
 * The lamp of each state. Its shape tells it from the others wherever colours do not: a ring, a half and a cone are a berth
 * that is empty, that waits and that is as it should be, and a can is one that somebody else has. Whoever listens is green.
 * With clients the lamp is bright and glows, and without any it is a plain green cone, which nobody takes for one that is off.
 */
export const LAMPS: Record<PortState, Bitmap> = {
  missing: { rows: RING, inks: { L: "var(--accent)", d: "var(--unlit)" } },
  starting: { rows: HALF, inks: { L: "var(--accent)", d: "var(--unlit)" } },
  idle: { rows: CALM_CONE, inks: { L: "var(--calm)", F: "var(--calm-body)" } },
  connected: { rows: CONE, inks: { L: "var(--ok)", C: "var(--core)" } },
  taken: { rows: CAN, inks: { L: "var(--bad)", C: "var(--core)" } },
  leftover: { rows: DIAMOND, inks: { L: "var(--wreck)", Y: "var(--warn)" } }
};

/** The same on the small vessels of a crowd */
export const SMALL_LAMPS: Record<PortState, Bitmap> = {
  missing: { rows: [".LLL.", "LdddL", "LdddL", "LdddL", ".LLL."], inks: LAMPS.missing.inks },
  starting: { rows: [".LLL.", "LLLdL", "LLLdL", "LLLdL", ".LLL."], inks: LAMPS.starting.inks },
  idle: { rows: ["..L..", "..L..", ".LFL.", ".LFL.", "LLLLL"], inks: LAMPS.idle.inks },
  connected: { rows: ["..L..", "..L..", ".LCL.", ".LCL.", "LLLLL"], inks: LAMPS.connected.inks },
  taken: { rows: ["LLLLL", "LLLLL", "LLCLL", "LLLLL", "LLLLL"], inks: LAMPS.taken.inks },
  leftover: { rows: ["..L..", ".LLY.", "LLLYY", ".LLY.", "..L.."], inks: LAMPS.leftover.inks }
};

/** What a lit lamp does to the dark around it */
const GLOWS: Partial<Record<PortState, string>> = { missing: "var(--accent-glow)", starting: "var(--accent-glow)", connected: "var(--ok-glow)", taken: "var(--bad-glow)", leftover: "var(--wreck-glow)" };
const GLASS = ["...ggggg...", ".ggggggggg.", ".ggggggggg.", "ggggggggggg", "ggggggggggg", "ggggggggggg", "ggggggggggg", "ggggggggggg", ".ggggggggg.", ".ggggggggg.", "...ggggg..."];

const PANES = ["FFFFFFFFF", "FWWWFWWWF", "FWWWFWWWF", "FWWWFWWWF", "FFFFFFFFF", "FWWWFWWWF", "FWWWFWWWF", "FWWWFWWWF", "FFFFFFFFF"];

/** What a container looks like: a window of the palazzo, which is lit while it runs */
export const WINDOWS: Record<"lit" | "dark", Bitmap> = {
  lit: { rows: PANES, inks: { F: "var(--frame)", W: "var(--pane)" } },
  dark: { rows: PANES, inks: { F: "var(--button-edge)", W: "var(--unlit)" } }
};

/** Sets a lamp in the middle of its glow. */
function inGlass({ rows, inks }: Bitmap, glow = "transparent"): Bitmap {
  return {
    rows: GLASS.map((row, y) => [...row].map((letter, x) => {
      const lamp = rows[y - 1]?.[x - 1] ?? ".";
      return lamp === "." ? letter : lamp;
    }).join("")),
    inks: { ...inks, g: glow }
  };
}

/** What each state looks like in the lists */
export const SIGNS = Object.fromEntries(
  (Object.keys(LAMPS) as PortState[]).map((state) => [state, inGlass(LAMPS[state], GLOWS[state])])
) as Record<PortState, Bitmap>;

/** The same in the words of a list of lights */
export const LIGHTS: Record<PortState, string> = {
  missing: "An amber ring, with nothing in it", starting: "Half of it, bright and dim in turn", idle: "Green, without a glow",
  connected: "Bright green, and it glows", taken: "Red, and it dips every four seconds", leftover: "Blue and yellow, as on a wreck buoy"
};
