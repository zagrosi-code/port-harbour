import "./log.css";
import { memo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LOG_SCOPES, eventLabel, filterLog, localTime, nameParts, uptimeLabel, type LogScope } from "../../../src/log";
import { counted } from "../../../src/text";
import { stateLabel } from "../../../src/watches";
import { Pixels } from "../pixels";
import { SIGNS } from "../signs";
import type { PortState } from "../state";
import type { Change, WatchedPort } from "../types";
import { vscode } from "../vscode";
import { ActionButton, FilterInput, ScopeButtons, Section } from "./controls";
import { NOTHING, groupByDay, listed, timeLabel } from "./logEntries";
import { SIGN_SCALE } from "./StateRow";

/** What each of these left at the port. Whether a server that is up has clients is not known here. */
const LEFT: Record<Change["kind"] | NonNullable<WatchedPort["now"]>["is"], PortState | undefined> = {
  started: "idle", restarted: "idle", stopped: "missing", replaced: "taken", up: undefined, down: "missing", taken: "taken"
};

/** What happened at the ports, the newest first, below those that VS Code tells about. */
export const LogTab = memo(function LogTab({ log, watches, visible, query, setQuery }: {
  log: readonly Change[];
  watches: readonly WatchedPort[];
  /** Out of sight nobody reads the list, so it goes on. */
  visible: boolean;
  query: string;
  setQuery: (query: string) => void;
}) {
  const [scope, setScope] = useState<LogScope>("All");
  const [seen, setSeen] = useState(NOTHING);
  const list = useRef<HTMLDivElement>(null);
  const { shown, waiting, seen: seenNow } = listed(filterLog(log, scope, query), seen, visible);
  if (seenNow !== seen) setSeen(seenNow);
  /** Whoever changes the filter asks for all that it finds. */
  const afresh = <Value,>(change: (value: Value) => void) => (value: Value) => {
    change(value);
    setSeen(NOTHING);
  };
  const showNew = () => {
    flushSync(() => setSeen(NOTHING));
    // The button above the list was in view, and so is the start of the list.
    list.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <WatchList watches={watches} />
      <FilterInput label="Filter log" placeholder="Find port, project or program…" value={query} onChange={afresh(setQuery)} />
      <ScopeButtons label="Show entries" scopes={LOG_SCOPES} value={scope} onChange={afresh(setScope)} />
      <Section title={counted(shown.length, "entry", "entries")}>
        <LogTools
          waiting={waiting}
          canExport={shown.length > 0}
          canClear={log.length > 0}
          onShowNew={showNew}
          onExport={() => vscode().postMessage({ type: "exportLog", scope, query })}
          onClear={() => vscode().postMessage({ type: "clearLog" })}
        />
        <div ref={list} className="log" role="group" aria-label="Log, newest first" tabIndex={-1}>
          {groupByDay(shown).map(({ day, name, entries }) => (
            <div key={day}>
              <h3>{name}</h3>
              <ul className="log-list">{entries.map((entry) => <Entry key={entry.id} entry={entry} day={day} />)}</ul>
            </div>
          ))}
          {!shown.length && (log.length ? <p>No matching entries</p> : <EmptyLog />)}
        </div>
      </Section>
    </>
  );
});

/** The first button comes and goes beside the others, so that nothing below them moves. */
export function LogTools({ waiting, canExport, canClear, onShowNew, onExport, onClear }: {
  /** How many new entries the list does not show yet. */
  waiting: number;
  canExport: boolean;
  canClear: boolean;
  onShowNew: () => void;
  onExport: () => void;
  onClear: () => void;
}) {
  return (
    <div className="row-actions log-tools">
      {waiting > 0 && <button aria-label={`Show ${waiting} new`} onClick={onShowNew}>{waiting} new</button>}
      <ActionButton label="Export…" title="Save all entries that match the filter as CSV or JSON" disabled={!canExport} onClick={onExport} />
      <ActionButton label="Clear log" disabled={!canClear} onClick={onClear} />
    </div>
  );
}

export function WatchList({ watches }: { watches: readonly WatchedPort[] }) {
  if (!watches.length) return null;
  return (
    <Section title={counted(watches.length, "watched port")}>
      <ul className="log-list">
        {watches.map(({ port, name, now }) => {
          const state = now ? stateLabel(now, name) : "Not known right now";
          return (
            <li key={port} className="log-entry watched">
              <PortName port={port} name={name} state={now && LEFT[now.is]} />
              <span className="row-actions">
                <ActionButton label="End watch" title={`Stop watching port ${port}`} onClick={() => vscode().postMessage({ type: "endWatch", port })} />
              </span>
              <span title={state}>{state}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Entry({ entry, day }: { entry: Change; day: string }) {
  // No line ends between a number and its unit.
  const uptime = uptimeLabel(entry).replace(/(\d) /g, "$1\u00a0");
  return (
    <li className="log-entry">
      <PortName port={entry.port} name={entry.server} state={LEFT[entry.kind]} />
      <time dateTime={localTime(entry.at)}>{timeLabel(entry, day)}</time>
      <span>{eventLabel(entry)}{uptime && `, ${uptime}`}</span>
    </li>
  );
}

function PortName({ port, name, state }: { port: number; name: Change["server"]; state?: PortState }) {
  const [server, ...rest] = nameParts(name);
  return (
    <>
      {state ? <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} /> : <span />}
      <b>{port}</b>
      <span className="name">{server}{rest.length > 0 && <span> · {rest.join(" · ")}</span>}</span>
    </>
  );
}

function EmptyLog() {
  return (
    <>
      <p>
        No entries yet. While Port Harbour is open or watches a port, servers that start, stop, restart or take over a port
        appear here. Reloading or closing the window empties the log.
      </p>
      <p>To be told about a port without looking, choose Watch port in its details.</p>
    </>
  );
}
