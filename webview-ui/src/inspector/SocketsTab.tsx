import { useState } from "react";
import { activityLabel, connKey, forwardLabel, type Conn, type Snapshot } from "../types";
import { NEON, portColor } from "./colors";
import { Section } from "./controls";
import { SelectedSocket } from "./SelectedSocket";
import { SCOPES, filterSockets, groupSockets, type Scope } from "./sockets";

export function SocketsTab({
  snapshot,
  selected,
  filterText,
  setFilterText,
  onSelect
}: {
  snapshot: Snapshot | null;
  selected: Conn | null;
  filterText: string;
  setFilterText: (s: string) => void;
  onSelect: (c: Conn | null) => void;
}) {
  const [scope, setScope] = useState<Scope>("All");
  const query = filterText.trim().toLowerCase();
  const conns = snapshot?.conns ?? [];
  const filtered = filterSockets(conns, scope, query);
  const groups = groupSockets(filtered);
  const selectedKey = selected && connKey(selected);

  return (
    <>
      <input
        type="text"
        aria-label="Filter sockets"
        placeholder="Find port, project or forward…"
        value={filterText}
        onChange={(e) => setFilterText(e.target.value)}
        style={{
          width: "100%",
          background: "transparent",
          border: `1px solid ${NEON.dim}`,
          color: NEON.text,
          fontFamily: "inherit",
          fontSize: 11,
          padding: "4px 8px",
          marginBottom: 8
        }}
      />
      <div className="socket-filter" role="group" aria-label="Show sockets">
        {SCOPES.map(name => (
          <button key={name} aria-pressed={scope === name} onClick={() => { setScope(name); onSelect(null); }}>{name}</button>
        ))}
      </div>
      {selected && <SelectedSocket conn={selected} conns={conns} onClear={() => onSelect(null)} />}
      <Section title={`SOCKETS (${filtered.length})`} color={NEON.cyan}>
        {groups.map(({ root, name, sockets }) => (
          <div key={root} role="group" aria-label={name}>
            {name && (
              <h3
                title={root || undefined}
                style={{ margin: "12px 0 4px", fontSize: 12, color: NEON.text, overflowWrap: "anywhere" }}
              >
                {name}
              </h3>
            )}
            {sockets.map((c) => {
              const key = connKey(c);
              return <SocketRow key={key} conn={c} selected={key === selectedKey} onSelect={onSelect} />;
            })}
          </div>
        ))}
        {!filtered.length && (
          <span style={{ color: NEON.dim }}>{scope === "Forwards" && !query
            ? "No forwards detected. In All, select a TCP listener and choose Mark as forward for a port you recognise from VS Code’s Ports view."
            : "No matching sockets"}</span>
        )}
      </Section>
    </>
  );
}

function SocketRow({ conn, selected, onSelect }: {
  conn: Conn;
  selected: boolean;
  onSelect: (c: Conn) => void;
}) {
  const label = conn.framework || conn.process;
  const title = conn.project ? `${label} · ${conn.project}` : label;
  return (
    <button
      onClick={() => onSelect(conn)}
      aria-pressed={selected}
      style={{
        display: "grid",
        gridTemplateColumns: "5ch 3ch minmax(0, 1fr)",
        alignItems: "baseline",
        width: "100%",
        columnGap: 10,
        rowGap: 2,
        padding: "4px 6px",
        marginBottom: 2,
        background: selected ? "#1f0f4a" : "transparent",
        border: `1px solid ${selected ? NEON.pink : "transparent"}`,
        color: NEON.text,
        cursor: "pointer",
        fontFamily: "inherit",
        fontSize: 11,
        textAlign: "left"
      }}
    >
      <span style={{ color: portColor(conn.port) }}>{conn.port}</span>
      <span style={{ color: NEON.dim }}>{conn.proto}</span>
      <span
        title={title}
        style={{ overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: NEON.cyan }}
      >
        {label}{conn.project && <span style={{ color: NEON.dim }}> · {conn.project}</span>}
      </span>
      {activityLabel(conn) && (
        <span style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
          <span style={{ color: NEON.yellow }}>{forwardLabel(conn)}</span>
          <span style={{ color: conn.clients ? "#87e7bd" : "#b1a6d1" }}>{activityLabel(conn)}</span>
        </span>
      )}
    </button>
  );
}
