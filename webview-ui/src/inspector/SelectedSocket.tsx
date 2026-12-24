import { rowRef } from "../../../src/listeners";
import { ACTION_LABELS, ownsForward, rowActions, type RowAction } from "../../../src/rows";
import { activityLabel, forwardLabel, type Conn } from "../types";
import { vscode } from "../vscode";
import { NEON, portColor, stateColor } from "./colors";
import { DetailRow, Section, btnStyle } from "./controls";

export function SelectedSocket({ conn, conns, onClear }: {
  conn: Conn;
  conns: Conn[];
  onClear: () => void;
}) {
  const actions = rowActions(conn, conns);
  const harmless = actions.filter((action) => action !== "stop");
  const sharedForward = conn.forward || (conn.pid != null && ownsForward(conn.pid, conns));

  return (
    <Section title="SELECTED" color={NEON.yellow}>
      {harmless.length > 0 && (
        <div className="row-actions">
          {harmless.map((action) => <ActionButton key={action} conn={conn} action={action} />)}
        </div>
      )}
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
          title="Label this listener until it disappears or this window closes"
          onClick={() => vscode().postMessage({ type: "markForward", marked: !conn.marked, ...rowRef(conn) })}
        >
          {conn.marked ? "Unmark forward" : "Mark as forward"}
        </button>
      )}
      {sharedForward && <p style={{ color: NEON.dim }}>Stop forwarding in the original tool or VS Code’s Ports view.</p>}
      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
        {actions.includes("stop") && <ActionButton conn={conn} action="stop" style={btnStyle(NEON.red)} />}
        <button onClick={onClear} style={btnStyle(NEON.dim)}>
          Clear
        </button>
      </div>
    </Section>
  );
}

function ActionButton({ conn, action, style }: { conn: Conn; action: RowAction; style?: React.CSSProperties }) {
  return (
    <button style={style} onClick={() => vscode().postMessage({ type: "rowAction", action, ...rowRef(conn) })}>
      {ACTION_LABELS[action]}
    </button>
  );
}
