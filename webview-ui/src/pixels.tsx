/** A picture in letters. Each stands for a colour, and dots stay empty. */
export interface Bitmap {
  rows: readonly string[];
  inks: Record<string, string>;
}

/** Points to where a click moves the edge of the list. */
export const ARROW: Record<"left" | "right", Bitmap> = {
  left: { rows: ["...#", "..##", ".###", "####", ".###", "..##", "...#"], inks: { "#": "currentColor" } },
  right: { rows: ["#...", "##..", "###.", "####", "###.", "##..", "#..."], inks: { "#": "currentColor" } }
};

/** Stands before what can be unfolded. In a square, it can be turned and stays on the grid. */
export const CHEVRON: Bitmap = {
  rows: ["..#....", "..##...", "...##..", "....##.", "...##..", "..##...", "..#...."], inks: { "#": "currentColor" }
};

/** Thrown to the right while it is on */
export const SWITCH: Record<"off" | "on", Bitmap> = {
  off: {
    rows: [".###########.", "#...........#", "#.kkk.......#", "#.kkk.......#", "#.kkk.......#", "#...........#", ".###########."],
    inks: { "#": "var(--button-edge)", k: "var(--dim)" }
  },
  on: {
    rows: [".###########.", "#############", "########kkk##", "########kkk##", "########kkk##", "#############", ".###########."],
    inks: { "#": "var(--on)", k: "var(--in-on)" }
  }
};

const drawn = new WeakMap<Bitmap, [ink: string, d: string][]>();

/** The unbroken stretches of each colour in a picture, as one path for each. A list shows the same few pictures in all of its rows. */
function pathsOf(picture: Bitmap) {
  const known = drawn.get(picture);
  if (known) return known;
  const { rows, inks } = picture;
  const paths = new Map<string, string>();
  for (const [y, row] of rows.entries()) {
    for (const run of row.matchAll(/([^.])\1*/g)) {
      const ink = inks[run[1]];
      if (ink) paths.set(ink, `${paths.get(ink) ?? ""}M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`);
    }
  }
  const all = [...paths];
  drawn.set(picture, all);
  return all;
}

/** A picture on the grid of the page, at a whole multiple. Without a title it is decoration. */
export function Pixels({ picture, scale = 1, title, className }: { picture: Bitmap; scale?: number; title?: string; className?: string }) {
  const [w, h] = [picture.rows[0].length, picture.rows.length];
  return (
    <svg
      className={className} width={w * scale} height={h * scale} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      {pathsOf(picture).map(([ink, d]) => <path key={ink} fill={ink} d={d} />)}
    </svg>
  );
}
