import { activityLabel, forwardLabel, type Conn } from "../types";
import { vscode } from "../vscode";
import { NEON, portColor, stateColor } from "./colors";
import { DetailRow, Section, btnStyle } from "./controls";

export function SelectedSocket({ conn, conns, onClear }: {
  conn: Conn;
  conns: Conn[];
  onClear: () => void;
}) {
  const sharedForward = conn.forward || (conn.pid != null &&
    conns.some(c => c.pid === conn.pid && c.forward));

  return (
    <Section title="SELECTED" color={NEON.yellow}>
      <DetailRow label="port" value={String(conn.port)} color={portColor(conn.port)} />
      {conn.forward && <DetailRow label="route" value={forwardLabel(conn)} color={NEON.cyan} />}
      {activityLabel(conn) && (
        <>
          <DetailRow label="clients" value={activityLabel(conn)} />
          <DetailRow label="last seen" value={conn.clients ? "Now" : conn.lastConnected !== undefined
            ? new Date(conn.lastConnected).toLocaleString() : "None observed"} />
          <p style={{ color: NEON.dim, margin: "4px 0 8px" }}>
            {conn.clients === undefined ? "Client count unavailable." :
              "Idle means no open TCP connections were seen on this scan."}
          </p>
        </>
      )}
      {conn.framework && <DetailRow label="detected" value={conn.framework} />}
      {conn.project && <DetailRow label="project" value={conn.project} />}
      {conn.project_root && <DetailRow label="root" value={conn.project_root} />}
      {!conn.framework && conn.service && <DetailRow label="port hint" value={conn.service} />}
      <DetailRow label="proto" value={conn.proto + (conn.ipv6 ? "6" : "")} />
      <DetailRow label="state" value={conn.state} color={stateColor(conn.state)} />
      <DetailRow label="pid" value={conn.pid != null ? String(conn.pid) : "·"} />
      <DetailRow label="process" value={conn.process} />
      <DetailRow label="user" value={conn.user} />
      <DetailRow label="local" value={conn.local} />
      <DetailRow label="remote" value={conn.remote} />
      {activityLabel(conn) && (!conn.forward || conn.marked) && (
        <button
          style={{ ...btnStyle(NEON.cyan), width: "100%", marginTop: 8 }}
          title="Label this listener until it disappears or the scanner stops"
          onClick={() => vscode().postMessage({
            type: "markForward", marked: !conn.marked, local: conn.local,
            ipv6: conn.ipv6, pid: conn.pid, process: conn.process, user: conn.user
          })}
        >
          {conn.marked ? "Unmark forward" : "Mark as forward"}
        </button>
      )}
      {sharedForward && <p style={{ color: NEON.dim }}>Stop forwarding in the original tool or VS Code’s Ports view.</p>}
      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
        {!sharedForward && <button
          disabled={conn.pid == null}
          onClick={() => conn.pid != null && vscode().postMessage({ type: "killPid", pid: conn.pid })}
          style={btnStyle(NEON.red)}
        >
          KILL PID
        </button>}
        <button onClick={onClear} style={btnStyle(NEON.dim)}>
          CLEAR
        </button>
      </div>
    </Section>
  );
}
