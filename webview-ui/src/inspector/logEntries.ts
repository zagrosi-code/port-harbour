import { clockLabel, localTime, placedAt } from "../../../src/log";
import type { Change } from "../types";

/** The numbers of the entries that the list has shown, before it has shown any. */
export const NOTHING: ReadonlySet<number> = new Set();

/**
 * What the list shows of what a filter found, and what it has shown by then. Whatever it has not shown yet waits until
 * somebody asks for it, so nothing moves that is being read. In an empty list, or out of sight, nothing can.
 */
export function listed(found: readonly Change[], seen: ReadonlySet<number>, isRead: boolean) {
  const shown = found.filter(({ id }) => seen.has(id));
  const waiting = found.length - shown.length;
  if (!waiting || (isRead && shown.length)) return { shown, waiting, seen };
  return { shown: found, waiting: 0, seen: new Set(found.map(({ id }) => id)) };
}

/** The entries of each day under its name, in the order in which they come. */
export function groupByDay(entries: readonly Change[]) {
  const days = new Map<string, Change[]>();
  for (const entry of entries) {
    const day = dayOf(placedAt(entry));
    const known = days.get(day);
    if (known) known.push(entry);
    else days.set(day, [entry]);
  }
  return [...days.values()].map((entries) => ({
    day: dayLabel(placedAt(entries[0]), { weekday: "long", day: "numeric", month: "long" }), entries
  }));
}

/** When it happened, or from when to when if nobody saw it or if it happened several times. Another day has its date. */
export function timeLabel(entry: Change) {
  const { at, from = at } = entry;
  const [start, end] = [from, at].map((time) => {
    const isSameDay = dayOf(time) === dayOf(placedAt(entry));
    return isSameDay ? clockLabel(time) : `${dayLabel(time, { day: "numeric", month: "short" })} ${clockLabel(time)}`;
  });
  return start === end ? end : `${start}–${end}`;
}

function dayOf(at: number) {
  return localTime(at).slice(0, 10);
}

/** In English, as everything else here. */
function dayLabel(at: number, format: Intl.DateTimeFormatOptions) {
  return new Date(at).toLocaleDateString("en-GB", format).replace(",", "");
}
