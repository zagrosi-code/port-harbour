import { clockLabel, localTime, placedAt } from "../../../src/log";
import type { Change } from "../types";

/** The numbers of the entries that the list has shown, before it has shown any. */
export const NOTHING: ReadonlySet<number> = new Set();

/**
 * What the list shows of what a filter found. Whatever it does not show yet waits until somebody asks for it, so nothing
 * moves that is being read. In an empty list, or out of sight, nothing can.
 */
export function listed(found: readonly Change[], seen: ReadonlySet<number>, isRead: boolean) {
  const known = found.filter(({ id }) => seen.has(id));
  const shown = isRead && known.length ? known : found;
  // What has left the list is forgotten, so that it waits like any other when it is found again.
  const isSame = shown.length === known.length && known.length === seen.size;
  return { shown, waiting: found.length - shown.length, seen: isSame ? seen : new Set(shown.map(({ id }) => id)) };
}

/** The entries under the days on which they got their places, in the order in which they come. */
export function groupByDay(entries: readonly Change[]) {
  const days: { day: string; name: string; entries: Change[] }[] = [];
  // From the oldest on, for none is under a day before that of those below it.
  for (const entry of [...entries].reverse()) {
    const at = placedAt(entry);
    if (!days.length || dayOf(at) > days[0].day) {
      days.unshift({ day: dayOf(at), name: dayLabel(at, { weekday: "long", day: "numeric", month: "long" }), entries: [] });
    }
    days[0].entries.unshift(entry);
  }
  return days;
}

/** When it happened, or from when to when if nobody saw it or if it happened several times. A time of another day has a date. */
export function timeLabel({ at, from = at }: Change, day: string) {
  const [start, end] = [from, at].map((time) => {
    return dayOf(time) === day ? clockLabel(time) : `${dayLabel(time, { day: "numeric", month: "short" })} ${clockLabel(time)}`;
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
