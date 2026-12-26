import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { containersAt, type Published } from "../../../src/docker";
import type { ExpectedPort } from "../../../src/expected";
import { reachOf } from "../../../src/reach";
import { berthKey, connKey, statusLabel, type Conn, type DockerContainer, type Snapshot } from "../types";
import { vscode } from "../vscode";
import { NEON, portColor } from "./colors";
import { ActionButton, FilterInput, ScopeButtons, Section } from "./controls";
import { ExpectedSection } from "./ExpectedList";
import { ORDERS, heaviestFirst, loadDescription, loadLabel, type Order } from "./load";
import { RowButton } from "./RowButton";
import { SelectedBerth } from "./SelectedBerth";
import { SelectedSocket } from "./SelectedSocket";
import { REACH_COLORS, SCOPES, emptyLabel, filterSockets, groupSockets, noteLabel, type Scope } from "./sockets";

export function SocketsTab({
  snapshot,
  containers,
  expected,
  selected,
  berth,
  filterText,
  setFilterText,
  onSelect
}: {
  snapshot: Snapshot | null;
  containers?: DockerContainer[];
  expected: readonly ExpectedPort[];
  selected: Conn | null;
  /** The expected port whose empty berth is chosen, if one is. */
  berth?: ExpectedPort;
  filterText: string;
  setFilterText: (s: string) => void;
  onSelect: (key: string | null) => void;
}) {
  const [scope, setScope] = useState<Scope>("All");
  const [order, setOrder] = useState<Order>("By project");
  const query = filterText.trim().toLowerCase();
  const conns = snapshot?.conns ?? [];
  const published = useMemo(() => containersAt(snapshot?.conns ?? [], containers ?? []), [snapshot, containers]);
  const filtered = filterSockets(conns, published, scope, query);
  // An older scanner tells no load, and then there is nothing to sort by.
  const hasLoads = conns.some(({ load }) => load);
  const groups = !hasLoads || order === "By project" ? groupSockets(filtered)
    : [{ root: "", name: "", sockets: heaviestFirst(filtered, order) }];
  const leftovers = filterSockets(conns, published, "Leftover", query).length;
  const port = selected?.port ?? berth?.port;
  const selectedKey = selected ? connKey(selected) : berth ? berthKey(berth.port) : null;
  const details = useRef<HTMLDivElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const selectedEntry = useRef<HTMLButtonElement>(null);
  /** The row that was pressed last, in one of the two lists. */
  const pressed = useRef<HTMLElement | null>(null);

  // The details open above lists that can be long. Focus moves there with them, and back to the row afterwards.
  const select = (key: string) => {
    pressed.current = document.activeElement as HTMLElement | null;
    flushSync(() => onSelect(key));
    // Every choice scrolls there by itself.
    details.current?.focus({ preventScroll: true });
  };
  const clear = () => {
    const isChosen = pressed.current?.isConnected && pressed.current.getAttribute("aria-pressed") === "true";
    const row = isChosen ? pressed.current : selectedRow.current ?? selectedEntry.current;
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
      {port !== undefined && (
        <div ref={details} className="selected-socket" data-anchor role="group" aria-label={`Port ${port}`} tabIndex={-1}>
          {selected && (
            <SelectedSocket
              conn={selected}
              conns={conns}
              expected={expected}
              now={snapshot?.ts}
              published={published.get(selected)}
              onClear={clear}
            />
          )}
          {berth && <SelectedBerth entry={berth} expected={expected} onClear={clear} />}
        </div>
      )}
      {scope === "All" && (
        <ExpectedSection
          expected={expected}
          query={query}
          conns={conns}
          selectedKey={selectedKey}
          chosenRef={selectedEntry}
          onSelect={select}
        />
      )}
      <Section title={`SOCKETS (${filtered.length})`} color={NEON.cyan}>
        {hasLoads && <ScopeButtons label="Sort sockets" scopes={ORDERS} value={order} onChange={setOrder} />}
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
                  onSelect={() => select(key)}
                />
              );
            })}
          </div>
        ))}
        {!filtered.length && (
          <span style={{ color: NEON.dim }}>{emptyLabel(snapshot, scope, query)}</span>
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
  onSelect: () => void;
}) {
  const label = published?.container.name || conn.framework || conn.process;
  const title = conn.project ? `${label} · ${conn.project}` : label;
  const reach = reachOf(conn, published);
  const note = noteLabel(conn, published);
  const status = statusLabel(conn, now);
  const description = conn.load && loadDescription(conn.load);
  /** What was said of the row when the keyboard came. It stays so until the keyboard leaves: nobody wants to hear each change. */
  const [told, setTold] = useState<string>();
  return (
    <RowButton
      columns="5ch 3ch minmax(0, 1fr)"
      chosen={selected}
      description={told ?? description}
      buttonRef={buttonRef}
      onClick={onSelect}
      onFocus={() => setTold(description ?? "")}
      onBlur={() => setTold(undefined)}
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
      {(conn.load || note || status) && (
        <span style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
          {/* As wide as the longest one, so that no line breaks elsewhere because a number has changed. */}
          {conn.load && <span aria-hidden="true" style={{ flexBasis: "26ch", color: NEON.dim }}>{loadLabel(conn.load)}</span>}
          {note && <span style={{ color: NEON.yellow }}>{note}</span>}
          <span style={{ marginLeft: "auto", color: conn.clients ? "#87e7bd" : "#b1a6d1" }}>{status}</span>
        </span>
      )}
    </RowButton>
  );
}
