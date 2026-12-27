import { lettering } from "./lettering";
import { beamRows, laid, LETTERS, LIGHTHOUSE } from "./mark";
import { type Bitmap, Pixels } from "./pixels";

/** As far as the light reaches. In the panel its edge cuts the beam off before that. */
const WIDTH = 300;
const [LAMP_X, NAME_X] = [10, 41];
/** So much sky lies above the lighthouse. */
const SKY = 3;

/** The lighthouse, and the name in its light */
const BRAND: Bitmap = {
  rows: laid(
    laid(
      beamRows(WIDTH - LAMP_X, SKY + LIGHTHOUSE.rows.length, SKY + 5).map((row) => ".".repeat(LAMP_X) + row),
      lettering("PORT HARBOUR", LETTERS, {}, { space: 5 }).rows, NAME_X, SKY + 4
    ),
    LIGHTHOUSE.rows, 0, SKY
  ),
  inks: {
    ...LIGHTHOUSE.inks, "#": "var(--on-beam)",
    ...Object.fromEntries([..."ABCDEFabcdef"].map((step) => [step, `var(--beam-${step === step.toUpperCase() ? "" : "edge-"}${step.toLowerCase()})`]))
  }
};

/** The mark and the name */
export function Brand() {
  return <span className="brand"><Pixels picture={BRAND} scale={2} title="Port Harbour" /></span>;
}
