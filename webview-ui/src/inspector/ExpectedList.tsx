import { answerTo, countPresent, isPresent, presenceLabel, type ExpectedPort } from "../../../src/expected";
import { counted } from "../../../src/text";
import { STATE_WORDS } from "../signs";
import { expectedShown } from "../state";
import { berthKey, connKey, keyAt, type Conn } from "../types";
import { vscode } from "../vscode";
import { ActionButton, DetailRow, Section } from "./controls";
import { StateRow } from "./StateRow";

/** Those whose port, name, folder or state contains lower-case `query`. */
function filterExpected(expected: readonly ExpectedPort[], query: string) {
  return expected.filter((entry) => {
    const { state, word } = expectedShown(entry);
    return [String(entry.port), namesOf(entry), presenceLabel(entry), word, state && STATE_WORDS[state]].some((field) => field?.toLowerCase().includes(query));
  });
}

/** What a project calls its port, and which project that is where the window has several. */
export function namesOf({ label, folder }: ExpectedPort) {
  return [label, folder].filter(Boolean).join(" · ");
}

/** How many of all are there, above those that need somebody or are on their way. */
export function ExpectedSection({ expected, query, listed, ...list }: ListProps & {
  query: string;
  /** What the list below shows */
  listed: readonly Conn[];
}) {
  const below = new Set(listed.map(connKey));
  // Whoever is there stands in the list below, unless a scan has missed it.
  const shown = filterExpected(expected, query).filter((entry) => !isPresent(entry) || !below.has(keyAt(entry, list.conns)));
  const present = countPresent(expected);
  return shown.length > 0 && (
    <Section
      title={present === undefined ? counted(expected.length, "expected port") : `${present} of ${expected.length} expected are up`}
      action={<StartMissing expected={expected} />}
    >
      <div role="group" aria-label="Expected ports"><ExpectedList expected={shown} {...list} /></div>
    </Section>
  );
}

/** Opens a list in VS Code, where each port can be ticked. */
function StartMissing({ expected }: { expected: readonly ExpectedPort[] }) {
  const missing = expected.filter(({ now }) => now?.is === "missing");
  return missing.length > 0 && (
    <ActionButton
      label="Start missing…"
      disabled={missing.every(({ start }) => start?.is === "coming")}
      onClick={() => vscode().postMessage({ type: "startMissing" })}
    />
  );
}

interface ListProps {
  expected: readonly ExpectedPort[];
  conns: readonly Conn[];
  selectedKey: string | null;
  /** The row of what is chosen. */
  chosenRef?: React.Ref<HTMLButtonElement>;
  /** Chooses the port, whoever comes and goes there. */
  onSelect: (key: string) => void;
}

/** What the projects want with the port of whatever is chosen and, if somebody else has it, where else they could go. */
export function ExpectedHere({ port, expected }: { port: number; expected: readonly ExpectedPort[] }) {
  const here = expected.filter((entry) => entry.port === port);
  const taken = here.filter(({ now }) => now?.is === "taken");
  const free = taken[0]?.free;
  return (
    <>
      {here.filter((entry) => !taken.includes(entry)).map((entry, i) => (
        <DetailRow key={i} label="expected" value={namesOf(entry) || "Yes"} />
      ))}
      {taken.map(({ label, folder }, i) => (
        <p key={i}>
          Taken: {label || "another server"} is expected here{folder && ` by ${folder}`}.
          {free !== undefined && i === taken.length - 1 && ` ${free} is free.`}
        </p>
      ))}
      <FreePort port={port} free={free} />
    </>
  );
}

/** Where else the server of a port that is taken could go */
export function FreePort({ port, free }: Pick<ExpectedPort, "port" | "free">) {
  return free !== undefined && (
    <div className="row-actions">
      <ActionButton label={`Copy free port ${free}`} onClick={() => vscode().postMessage({ type: "copyFree", port })} />
    </div>
  );
}

/** Each port that the projects expect, and who is there. */
export function ExpectedList({ expected, conns, selectedKey, chosenRef, onSelect }: ListProps) {
  return (
    <>
      {expected.map((entry) => {
        const { port, label, folder } = entry;
        const key = berthKey(port, folder);
        const shownKey = keyAt(entry, conns);
        const chosen = shownKey === selectedKey;
        return (
          <StateRow
            key={key}
            port={port}
            {...expectedShown(entry, conns.find((conn) => connKey(conn) === shownKey))}
            name={label}
            whose={folder}
            answer={entry.now?.is === "taken" ? answerTo(entry).map((part, i) => i ? part : `By ${part}`) : answerTo(entry)}
            chosen={chosen}
            buttonRef={chosen ? chosenRef : undefined}
            onClick={() => onSelect(key)}
          />
        );
      })}
    </>
  );
}
