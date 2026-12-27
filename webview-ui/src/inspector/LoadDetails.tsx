import { isListener } from "../../../src/listeners";
import { portsLabel } from "../../../src/text";
import type { Conn } from "../types";
import { DetailRow, Note } from "./controls";
import { cpuLabel, sizeLabel } from "./load";

/** What a server takes of the computer, and what these numbers count. */
export function LoadDetails({ conn: { load, pid, port }, conns }: { conn: Conn; conns: readonly Conn[] }) {
  if (!load) return null;
  const ports = new Set(conns.filter((row) => pid !== null && row.pid === pid && row.port !== port && isListener(row)).map((row) => row.port));
  const notes = [
    load.processes > 1 && `These numbers are for ${load.processes} processes: those at this port and all that they started. Memory that they share counts for each of them.`,
    ports.size > 0 && `The same process also has ${portsLabel([...ports].sort((a, b) => a - b))}.`
  ].filter(Boolean);
  return (
    <>
      <DetailRow label="memory" value={sizeLabel(load.memory_bytes)} />
      {load.cpu_percent !== undefined && <DetailRow label="cpu" value={cpuLabel(load.cpu_percent)} />}
      {notes.length > 0 && <Note>{notes.join(" ")}</Note>}
    </>
  );
}
