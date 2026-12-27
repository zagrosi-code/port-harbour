import { type FocusEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Selection } from "../types";
import { focusOffers } from "../useFocusReturn";
import type { ScenicHit } from "./hits";
import { PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";
import { heirOf, inOrder, inPicture, listSights, type Sight, sightAfter, wordsOf } from "./sights";
import type { ShipHit } from "./vessel";
import type { Area, useView } from "./view";

interface Reach {
  /** All that can be reached, in the order of the arrow keys. */
  sights: Sight[];
  /** What the keyboard was on last, unless something else has been chosen since. */
  last?: string;
}

/** How far a sight may drift from where assistive technology finds it. */
const DRIFT = 16;

/** How much of the scene around a sight comes into view with it. */
const MARGIN = 10;

const STEPS: Record<string, [right: number, down: number]> = {
  ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1]
};

/** Lets the keyboard go from sight to sight, keeps the one it is on in view, and finds another when that is gone. */
export function useKeyboard(view: ReturnType<typeof useView>, selection: Selection, selectedKey: string | null, { onReach, onPress }: {
  onReach: () => void;
  onPress: (sight: Sight) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [options] = useState(() => new Map<string, HTMLElement>());
  /** Where each option was put, in a harbour of which size */
  const [places] = useState(() => new WeakMap<HTMLElement, { area: Area; harbour: string }>());
  const [reach, setReach] = useState<Reach>({ sights: [] });
  const latest = useRef(reach);
  /** What the keyboard is on, for as long as it is in the picture. */
  const shown = useRef<Sight>();
  const orphaned = useRef(false);

  /** Whether the keyboard is on a sight. While the editor has it, it is not. */
  const isHere = () => document.hasFocus() && Boolean(listRef.current?.contains(document.activeElement));
  const find = (key?: string) => latest.current.sights.find((sight) => sight.key === key);
  const update = (next: Reach) => {
    latest.current = next;
    setReach(next);
  };
  const follow = () => view.follow(() => {
    const area = find(latest.current.last)?.area;
    return area && inPicture({
      x: area.x - MARGIN, y: area.y - MARGIN, w: area.w + 2 * MARGIN, h: area.h + 2 * MARGIN
    });
  });

  /** Puts every option over its sight. */
  const place = () => {
    const { sights, last } = latest.current;
    const here = isHere();
    const harbour = [PIXEL_W, PIXEL_H, SKY_TOP].join();
    for (const { key, area } of sights) {
      const option = options.get(key);
      if (!option) continue;
      const before = places.get(option);
      if (before?.harbour === harbour && isNear(before.area, area, here && key === last ? 0 : DRIFT)) continue;
      places.set(option, { area, harbour });
      Object.assign(option.style, {
        left: percent(area.x, PIXEL_W), top: percent(area.y - SKY_TOP, PIXEL_H - SKY_TOP),
        width: percent(area.w, PIXEL_W), height: percent(area.h, PIXEL_H - SKY_TOP)
      });
    }
  };

  useLayoutEffect(() => {
    place();
    if (orphaned.current) options.get(reach.last ?? "")?.focus({ preventScroll: true });
    orphaned.current = false;
  }, [reach]);

  // The Tab key leads to what has been chosen by other means.
  useEffect(() => {
    if (!isHere()) update({ sights: latest.current.sights });
  }, [selection]);

  return {
    isHere,
    /** What the keyboard is on, for the picture to say. */
    described: () => isHere() ? shown.current : undefined,
    /** Takes in what a frame shows. */
    see(ships: ShipHit[], scenery: readonly ScenicHit[], now?: number) {
      const { sights: before, last } = latest.current;
      const sights = listSights(ships, scenery, before, now);
      const here = isHere();
      const held = find(last);
      const next = { sights, last };
      shown.current = sights.find(({ key }) => key === last);
      if (held && shown.current) {
        const { gist, age } = shown.current;
        // A screen reader says again whatever changes.
        if (here && gist === held.gist && age >= held.age) shown.current.lines = held.lines;
      } else if (held && (here ? held.kind === "Scenery" : !document.hasFocus())) {
        // Whatever swims off stays until a key is pressed, and anything stays until the editor gives the keyboard back.
        next.sights = [...sights, held].sort(inOrder);
      } else if (held) {
        next.last = heirOf(held, before, sights)?.key;
        orphaned.current = here;
      }
      const isNews = next.last !== last || next.sights.length !== before.length
        || next.sights.some((sight, i) => sight.key !== before[i].key || wordsOf(sight) !== wordsOf(before[i]));
      if (isNews) update(next);
      else latest.current = next;
      place();
    },
    list: {
      listRef,
      options,
      sights: reach.sights,
      /** Where the Tab key leads. */
      stop: [reach.last, selectedKey, reach.sights[0]?.key].find((key) => reach.sights.some((sight) => sight.key === key)),
      /** The list on the page may be older than the picture, in which some sights move on. */
      onPress(key: string) {
        const sight = find(key);
        if (sight) onPress(sight);
      },
      onReach(key: string) {
        onReach();
        if (key !== latest.current.last) update({ ...latest.current, last: key });
        follow();
      },
      onBlur({ currentTarget, relatedTarget }: FocusEvent) {
        if (!currentTarget.contains(relatedTarget)) view.follow(null);
      },
      onKeyDown(event: KeyboardEvent) {
        const { key, shiftKey, ctrlKey, metaKey, altKey, repeat } = event;
        const { sights, last } = latest.current;
        const here = find(last);
        if (!here || ctrlKey || metaKey || altKey) return;
        const zoom = { "+": 1, "=": 1, "-": -1 }[key];
        const next = sightAfter(key, here, sights);
        if (shiftKey && key in STEPS) view.panBy(...STEPS[key]);
        else if (key === "Escape") focusOffers();
        else {
          if (next) options.get(next.key)?.focus({ preventScroll: true });
          else if (zoom) view.zoomBy(zoom);
          else if (key === "0") view.reset();
          else if (key === "Enter" || key === " ") {
            if (!repeat) onPress(here);
          } else return;
          // Whatever has been moved out of view comes back, even if the key leads no further.
          follow();
        }
        event.preventDefault();
      }
    }
  };
}

function isNear(one: Area, other: Area, distance: number) {
  return (["x", "y", "w", "h"] as const).every((side) => Math.abs(one[side] - other[side]) <= distance);
}

function percent(part: number, whole: number) {
  return `${100 * part / whole}%`;
}
