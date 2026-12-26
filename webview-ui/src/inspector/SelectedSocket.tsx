import type { Published } from "../../../src/docker";
import type { ExpectedPort } from "../../../src/expected";
import { isListener, rowRef } from "../../../src/listeners";
import { localMapping, reachNote, reachOf } from "../../../src/reach";
import { ACTION_LABELS, protectedBy, rowActions, type RowAction } from "../../../src/rows";
import { activityLabel, ageLabel, connKey, routeLabel, type Conn } from "../types";
import { vscode } from "../vscode";
import { NEON, portColor, stateColor } from "./colors";
import { progressLabel } from "./containers";
import { ActionButton, DetailRow, Section, btnStyle } from "./controls";
import { ExpectedHere } from "./ExpectedList";
import { LoadDetails } from "./LoadDetails";
import { startable, StartControls } from "./StartControls";
import { REACH_COLORS } from "./sockets";

export function SelectedSocket({ conn, conns, expected, now, published, onClear }: {
  conn: Conn;
  conns: Conn[];
  expected: readonly ExpectedPort[];
  /** When the scan was made. */
  now?: number;
  published?: Published;
  onClear: () => void;
}) {
  const actions = rowActions(conn, conns, published);
  const harmless = actions.filter((action) => action !== "stop" && action !== "stopContainer");
  const guard = protectedBy(conn, conns);
  const reach = reachOf(conn, published);
  const note = reachNote(conn, published);
  const mapping = localMapping(conn, published);
  const route = routeLabel(conn, published);
  const container = published?.container;
  const age = ageLabel(conn.started_at, now);
  const act = (action: RowAction) => vscode().postMessage({ type: "rowAction", action, ...rowRef(conn) });

  return (
    <Section title="SELECTED" color={NEON.yellow}>
      {harmless.length > 0 && (
        <div className="row-actions">
          {/* One button begins and ends a watch, so that it keeps the keyboard. */}
          {harmless.map((action) => (
            <ActionButton key={action === "unwatch" ? "watch" : action} label={ACTION_LABELS[action]} onClick={() => act(action)} />
          ))}
        </div>
      )}
      <DetailRow label="port" value={String(conn.port)} color={portColor(conn.port)} />
      {isListener(conn) && <ExpectedHere port={conn.port} expected={expected} />}
      {isListener(conn) && startable(conn.port, expected).map((entry) => <StartControls key={entry.folder ?? ""} entry={entry} />)}
      {reach && <DetailRow label="reach" value={reach} color={REACH_COLORS[reach]} />}
      {note && (
        <p style={{ color: NEON.dim, margin: "4px 0 8px", overflowWrap: "anywhere" }}>
          {note}
          {conn.keep_local && <> Keep it local with <span style={{ color: NEON.text }}>{conn.keep_local}</span>.</>}
          {mapping && <> Publish it as <span style={{ color: NEON.text }}>{mapping}</span> to keep it local.</>}
        </p>
      )}
      {container && <DetailRow label="container" value={container.name} color={NEON.cyan} />}
      {container && <DetailRow label="image" value={container.image} />}
      {route && <DetailRow label="route" value={route} color={NEON.cyan} />}
      {age && <DetailRow label="started" value={`${age} ago`} />}
      <LoadDetails conn={conn} conns={conns} />
      {activityLabel(conn) && (
        <>
          <DetailRow label="clients" value={activityLabel(conn)} />
          <DetailRow label="last seen" value={conn.clients ? "Now" : conn.lastConnected !== undefined
            ? new Date(conn.lastConnected).toLocaleString() : "None observed"} />
          <p style={{ color: NEON.dim, margin: "4px 0 8px" }}>
            {conn.clients === undefined ? "Client count unavailable." : conn.leftover
              ? "Leftover: its project is not open in any window that Port Harbour knows of, and no client was seen since it began to watch."
              : "Idle means no open TCP connections were seen on this scan."}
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
      {guard === "forward" && <p style={{ color: NEON.dim }}>Stop forwarding in the original tool or VS Code’s Ports view.</p>}
      {guard === "tunnel" && <p style={{ color: NEON.dim }}>This process keeps a forward or a tunnel open. Stop it in the tool that started it.</p>}
      {guard === "engine" && !container && (
        <p style={{ color: NEON.dim }}>This process runs every container, so it cannot be stopped here.</p>
      )}
      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
        {/* Another process gets a button of its own, so that Enter never stops one that has only just come here. */}
        {actions.includes("stop") && (
          <ActionButton key={connKey(conn)} label={ACTION_LABELS.stop} style={btnStyle(NEON.red)} onClick={() => act("stop")} />
        )}
        {actions.includes("stopContainer") && (
          <ActionButton
            label={container?.busy ? progressLabel(container.busy) : ACTION_LABELS.stopContainer}
            disabled={Boolean(container?.busy)}
            style={btnStyle(NEON.red)}
            onClick={() => act("stopContainer")}
          />
        )}
        <button onClick={onClear} style={btnStyle(NEON.dim)}>
          Clear
        </button>
      </div>
    </Section>
  );
}
