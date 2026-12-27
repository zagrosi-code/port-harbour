import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { containersAt, type Published } from "../../../src/docker";
import type { ExpectedPort } from "../../../src/expected";
import { isListener } from "../../../src/listeners";
import { reachOf } from "../../../src/reach";
import { counted } from "../../../src/text";
import { shownOf, wordOf } from "../state";
import { ageLabel, berthKey, connKey, routeLabel, type Conn, type DockerContainer, type Snapshot } from "../types";
import { vscode } from "../vscode";
import { ActionButton, FilterInput, ScopeButtons, Section } from "./controls";
import { ExpectedSection } from "./ExpectedList";
import { ORDERS, heaviestFirst, loadDescription, loadLabel, type Order } from "./load";
import { SelectedBerth } from "./SelectedBerth";
import { SelectedSocket } from "./SelectedSocket";
import { SCOPES, emptyLabel, expectedHere, expectedServers, filterSockets, groupSockets, type Scope } from "./sockets";
import { offersAt } from "./StartControls";
import { StateRow } from "./StateRow";
import { REACH_TONES } from "./tones";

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
  const servers = expectedServers(expected, conns);
  const filtered = filterSockets(conns, published, scope, query, expected);
  // An older scanner tells no load, and then there is nothing to sort by.
  const hasLoads = conns.some(({ load }) => load);
  const groups = !hasLoads || order === "By project" ? groupSockets(filtered)
    : [{ root: "", name: "", sockets: heaviestFirst(filtered, order) }];
  const leftovers = filterSockets(conns, published, "Leftover", query, expected).length;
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
        label="Filter ports"
        placeholder="Find port, project or container…"
        value={filterText}
        onChange={setFilterText}
      />
      <ScopeButtons
        label="Show ports"
        scopes={SCOPES}
        counts={{ Leftover: leftovers || undefined }}
        value={scope}
        onChange={(name) => { setScope(name); onSelect(null); }}
      />
      {scope === "Leftover" && leftovers > 0 && <TidyUp />}
      {port !== undefined && (
        <div
          ref={details} className="selected-socket chosen" role="group" aria-label={`Port ${port}`} tabIndex={-1} data-anchor
          data-own-anchor={offersAt({ conn: selected, berth }, expected).length ? "" : undefined}
        >
          {selected && (
            <SelectedSocket
              conn={selected}
              label={servers.get(connKey(selected))?.label}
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
          listed={filtered}
          selectedKey={selectedKey}
          chosenRef={selectedEntry}
          onSelect={select}
        />
      )}
      <Section
        // With `harbour.showAll`, the rows are also connections.
        title={counted(filtered.length, snapshot?.listening_only === false ? "socket" : "port")}
        action={hasLoads && <ScopeButtons label="Sort ports" scopes={ORDERS} value={order} onChange={setOrder} />}
      >
        {groups.map(({ root, name, sockets }) => (
          <div key={root} role="group" aria-label={name}>
            {name && <h3 className="group-name" title={root || undefined}>{name}</h3>}
            {sockets.map((c) => {
              const key = connKey(c);
              const selected = key === selectedKey;
              const own = servers.get(key);
              return (
                <SocketRow
                  key={key}
                  conn={c}
                  own={own}
                  now={snapshot?.ts}
                  published={published.get(c)}
                  expected={expected}
                  selected={selected}
                  buttonRef={selected ? selectedRow : undefined}
                  // A server that a project expects stays chosen while it goes and comes.
                  onSelect={() => select(own ? berthKey(own.port, own.folder) : key)}
                />
              );
            })}
          </div>
        ))}
        {!filtered.length && <p className="fine-print">{emptyLabel(snapshot, scope, query)}</p>}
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

function SocketRow({ conn, own, now, published, expected, selected, buttonRef, onSelect }: {
  conn: Conn;
  /** Where a project expects this server, if one does, and what it calls it */
  own?: ExpectedPort;
  now?: number;
  published?: Published;
  expected: readonly ExpectedPort[];
  selected: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onSelect: () => void;
}) {
  const reach = reachOf(conn, published);
  const age = ageLabel(conn.started_at, now);
  const [name, ...whose] = [own?.label, published?.container.name || conn.framework || conn.process, conn.project].filter(Boolean);
  const shown = shownOf(conn, expectedHere(conn, expected));
  // That it has the port of somebody else is said first, and what goes on there besides.
  const about = [shown.state === "taken" && wordOf(shownOf(conn)), routeLabel(conn, published), conn.proto !== "TCP" && conn.proto, age && `${age} old`]
    .filter(Boolean).join(" · ");
  const description = conn.load && loadDescription(conn.load);
  /** What was said of the row when the keyboard came. It stays so until the keyboard leaves: nobody wants to hear each change. */
  const [told, setTold] = useState<string>();
  return (
    <StateRow
      berth={own ? berthKey(own.port, own.folder) : isListener(conn) ? "" : undefined}
      port={conn.port}
      {...shown}
      name={name}
      whose={whose.join(" · ")}
      more={<>
        <span>{about}{reach && <>{about && " · "}<span className={REACH_TONES[reach]}>{reach}</span></>}</span>
        {/* For the eye alone, as the row has it as a description. */}
        {conn.load && <span className="load" aria-hidden="true">{loadLabel(conn.load)}</span>}
      </>}
      description={told ?? description}
      chosen={selected}
      buttonRef={buttonRef}
      onClick={onSelect}
      onFocus={() => setTold(description ?? "")}
      onBlur={() => setTold(undefined)}
    />
  );
}
