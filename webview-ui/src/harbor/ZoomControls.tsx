import { type Bitmap, Pixels } from "../pixels";

interface Props {
  zoomBy: (step: number) => void;
  reset: () => void;
}

export function ZoomControls({ zoomBy, reset }: Props) {
  return (
    <div className="zoom-controls">
      <button aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(-1)}>
        <Pixels picture={LESS} scale={2} />
      </button>
      <button aria-label="Reset zoom" title="Reset zoom" onClick={reset}>
        <Pixels picture={WHOLE} scale={2} />
      </button>
      <button aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1)}>
        <Pixels picture={MORE} scale={2} />
      </button>
    </div>
  );
}

const inks = { "#": "currentColor" };
const LESS: Bitmap = { rows: [".....", ".....", "#####", ".....", "....."], inks };
const MORE: Bitmap = { rows: ["..#..", "..#..", "#####", "..#..", "..#.."], inks };
/** The corners of the whole picture */
const WHOLE: Bitmap = { rows: ["##.##", "#...#", ".....", "#...#", "##.##"], inks };
