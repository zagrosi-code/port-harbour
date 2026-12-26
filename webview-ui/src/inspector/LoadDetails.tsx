import { counted, portsLabel } from "../../../src/text";
import type { Conn } from "../types";
import { NEON } from "./colors";
import { DetailRow } from "./controls";
import { processorLabel, sizeLabel } from "./load";

/** What a server takes of the computer, and what these numbers count. */
export function LoadDetails({ conn: { load, pid, port }, conns }: { conn: Conn; conns: readonly Conn[] }) {
  if (!load) return null;
  const started = load.processes - 1;
  const ports = new Set(conns.filter((row) => pid !== null && row.pid === pid && row.port !== port).map((row) => row.port));
  const notes = [
    started > 0 && `Together with ${counted(started, "process", "processes")} that it started. Memory that they share counts for each of them.`,
    ports.size > 0 && `The same process also has ${portsLabel([...ports].sort((a, b) => a - b))}.`
  ].filter(Boolean);
  return (
    <>
      <DetailRow label="memory" value={sizeLabel(load.memory_bytes)} />
      {load.cpu_percent !== undefined && <DetailRow label="processor" value={processorLabel(load.cpu_percent)} />}
      {notes.length > 0 && <p style={{ color: NEON.dim, margin: "4px 0 8px" }}>{notes.join(" ")}</p>}
    </>
  );
}
