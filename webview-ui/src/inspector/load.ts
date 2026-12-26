// What servers take of the computer, in words, and which of them takes the most.
import type { Load } from "../../../src/listeners";
import type { Conn } from "../types";

export const ORDERS = ["By project", "By memory", "By processor"] as const;
export type Order = (typeof ORDERS)[number];

/** Such as "480 MB" or "1.2 GB". The scanner tells two digits, so that not every scan changes them. */
export function sizeLabel(bytes: number) {
  const rounded = Number(bytes.toPrecision(2));
  return rounded < 1e9 ? `${rounded / 1e6} MB` : `${rounded / 1e9} GB`;
}

export function processorLabel(percent: number) {
  return `${percent}% of one core`;
}

/** Both numbers for a narrow list. A line can end between them, and not within one. */
export function loadLabel({ memory_bytes, cpu_percent }: Load) {
  const parts = [sizeLabel(memory_bytes), ...(cpu_percent === undefined ? [] : [processorLabel(cpu_percent)])];
  return parts.map((part) => part.replaceAll(" ", "\u00a0")).join(" · ");
}

/** Both numbers for somebody who does not see where they stand. */
export function loadDescription({ memory_bytes, cpu_percent }: Load) {
  return `${sizeLabel(memory_bytes)} of memory${cpu_percent === undefined ? "" : `, ${processorLabel(cpu_percent)}`}`;
}

/** The heaviest first and equal ones by port, so that no two change places for nothing. Those without a number come last. */
export function heaviestFirst(conns: readonly Conn[], order: Exclude<Order, "By project">) {
  const taken = ({ load }: Conn) => (order === "By memory" ? load?.memory_bytes : load?.cpu_percent) ?? -1;
  return [...conns].sort((a, b) => taken(b) - taken(a) || a.port - b.port);
}
