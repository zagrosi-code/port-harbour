import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { containersAt, type Published } from "../../../src/docker";
import { reachOf } from "../../../src/reach";
import { leftoverRule } from "../../../src/servers";
import { connKey, statusLabel, type Conn, type DockerContainer, type Snapshot } from "../types";
import { vscode } from "../vscode";
import { NEON, portColor } from "./colors";
import { ActionButton, FilterInput, ScopeButtons, Section } from "./controls";
import { SelectedSocket } from "./SelectedSocket";
import { REACH_COLORS, SCOPES, filterSockets, groupSockets, noteLabel, type Scope } from "./sockets";

/** What a filter says when nothing at all is behind it. */
const EMPTY: Partial<Record<Scope, string>> = {
  Network: "No server that you can see is open to the network. Those of other users may be missing.",
  Forwards: "No forwards detected. In All, select a TCP listener and choose Mark as forward for a port you recognise from VS Code’s Ports view.",
  Leftover: `No leftover servers. ${leftoverRule("longer ago than harbour.leftoverHours says")} Nor can it without an open folder on this computer, or while a drive does not answer.`
};

export function SocketsTab({
  snapshot,
  containers,
  selected,
  filterText,
  setFilterText,
  onSelect
}: {
  snapshot: Snapshot | null;
  containers?: DockerContainer[];
  selected: Conn | null;
  filterText: string;
  setFilterText: (s: string) => void;
  onSelect: (c: Conn | null) => void;
}) {
  const [scope, setScope] = useState<Scope>("All");
  const query = filterText.trim().toLowerCase();
  const conns = snapshot?.conns ?? [];
  const published = useMemo(() => containersAt(snapshot?.conns ?? [], containers ?? []), [snapshot, containers]);
  const filtered = filterSockets(conns, published, scope, query);
  const groups = groupSockets(filtered);
  const leftovers = filterSockets(conns, published, "Leftover", query).length;
  const selectedKey = selected && connKey(selected);
  const details = useRef<HTMLDivElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);

  // The details open above a list that can be long. Focus moves there with them, and back to the row afterwards.
  const select = (conn: Conn) => {
    // Another selection scrolls to the top by itself. Choosing the same row again does not.
    const preventScroll = connKey(conn) !== selectedKey;
    flushSync(() => onSelect(conn));
    details.current?.focus({ preventScroll });
  };
  const clear = () => {
    const row = selectedRow.current;
    flushSync(() => onSelect(null));
    row?.focus();
  };

  return (
    <>
      <FilterInput
        label="Filter sockets"
        placeholder="Find port, project or container…"
        value={filterText}
        onChange={setFilterText}
      />
      <ScopeButtons
        label="Show sockets"
        scopes={SCOPES}
        counts={{ Leftover: leftovers || undefined }}
        value={scope}
        onChange={(name) => { setScope(name); onSelect(null); }}
      />
      {scope === "Leftover" && leftovers > 0 && <TidyUp />}
      {selected && (
        <div ref={details} className="selected-socket" role="group" aria-label={`Port ${selected.port}`} tabIndex={-1}>
          <SelectedSocket conn={selected} conns={conns} now={snapshot?.ts} published={published.get(selected)} onClear={clear} />
        </div>
      )}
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
              const selected = key === selectedKey;
              return (
                <SocketRow
                  key={key}
                  conn={c}
                  now={snapshot?.ts}
                  published={published.get(c)}
                  selected={selected}
                  buttonRef={selected ? selectedRow : undefined}
                  onSelect={select}
                />
              );
            })}
          </div>
        ))}
        {!filtered.length && (
          <span style={{ color: NEON.dim }}>{(!query && EMPTY[scope]) || "No matching sockets"}</span>
        )}
      </Section>
    </>
  );
}

/** Opens a list in VS Code, where each of them can be ticked. */
export function TidyUp() {
  return (
    <div className="row-actions">
      <ActionButton label="Tidy up…" onClick={() => vscode().postMessage({ type: "tidyUp" })} />
    </div>
  );
}

function SocketRow({ conn, now, published, selected, buttonRef, onSelect }: {
  conn: Conn;
  now?: number;
  published?: Published;
  selected: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onSelect: (c: Conn) => void;
}) {
  const label = published?.container.name || conn.framework || conn.process;
  const title = conn.project ? `${label} · ${conn.project}` : label;
  const reach = reachOf(conn, published);
  const note = noteLabel(conn, published);
  const status = statusLabel(conn, now);
  return (
    <button
      ref={buttonRef}
      data-anchor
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
      {/* If that leaves less than 12ch for the name, the reach goes below it. */}
      <span style={{ display: "flex", flexWrap: "wrap", columnGap: 10 }}>
        <span
          title={title}
          style={{ flex: "1 1 12ch", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: NEON.cyan }}
        >
          {label}{conn.project && <span style={{ color: NEON.dim }}> · {conn.project}</span>}
        </span>
        {reach && <span style={{ color: REACH_COLORS[reach] }}>{reach}</span>}
      </span>
      {(note || status) && (
        <span style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
          <span style={{ color: NEON.yellow }}>{note}</span>
          <span style={{ marginLeft: "auto", color: conn.clients ? "#87e7bd" : "#b1a6d1" }}>{status}</span>
        </span>
      )}
    </button>
  );
}
