import type { ShipHit } from "./vessel";
import type { Area } from "./view";

/** A berth with so much water around it that nobody has to look for it at the edge of the view. It stays where it is while a vessel drifts. */
export function berthArea(key: string | null, hits: readonly ShipHit[]): Area | undefined {
  const home = hits.find((hit) => hit.key === key)?.home;
  return home && { x: home.x - 60, y: home.y - 60, w: 120, h: 120 };
}

/** What a closer look goes to, of all that is in view: the chosen berth, or else the one in the middle of the others */
export function closeUp(hits: readonly ShipHit[], selectedKey: string | null, { x, y, w, h }: Area): string | null {
  const inView = hits.filter(({ home }) => home.x >= x && home.x <= x + w && home.y >= y && home.y <= y + h);
  if (inView.some(({ key }) => key === selectedKey)) return selectedKey;
  const [middle, level] = (["x", "y"] as const).map((axis) => {
    const places = inView.map(({ home }) => home[axis]);
    return (Math.min(...places) + Math.max(...places)) / 2;
  });
  const away = ({ home }: ShipHit) => Math.hypot(home.x - middle, home.y - level);
  return inView.sort((a, b) => away(a) - away(b))[0]?.key ?? null;
}
