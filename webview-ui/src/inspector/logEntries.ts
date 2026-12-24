import { clockLabel, localTime } from "../../../src/log";
import type { Change } from "../types";

/** What the list of the log has shown before it has shown anything. */
export const NOTHING = -1;

/**
 * What the list shows of what a filter found. Whatever is newer than `seen` waits until somebody asks for it, so nothing
 * moves that is being read. In an empty list nothing can move.
 */
export function listed(found: readonly Change[], seen: number) {
  const shown = found.filter(({ id }) => id <= seen);
  return shown.length ? { shown, waiting: found.length - shown.length } : { shown: found, waiting: 0 };
}

/** The entries of each day under its name, in the order in which they come. */
export function groupByDay(entries: readonly Change[]) {
  const days = new Map<string, Change[]>();
  for (const entry of entries) {
    const known = days.get(dayOf(entry.at));
    if (known) known.push(entry);
    else days.set(dayOf(entry.at), [entry]);
  }
  return [...days.values()].map((entries) => ({
    day: dayLabel(entries[0].at, { weekday: "long", day: "numeric", month: "long" }), entries
  }));
}

/** When it happened, or from when to when if nobody saw it or if it happened several times. */
export function timeLabel({ at, from = at }: Change) {
  const [start, end] = [from, at].map(clockLabel);
  if (dayOf(from) !== dayOf(at)) return `${dayLabel(from, { day: "numeric", month: "short" })} ${start}–${end}`;
  return start === end ? end : `${start}–${end}`;
}

function dayOf(at: number) {
  return localTime(at).slice(0, 10);
}

/** In English, as everything else here. */
function dayLabel(at: number, format: Intl.DateTimeFormatOptions) {
  return new Date(at).toLocaleDateString("en-GB", format).replace(",", "");
}
