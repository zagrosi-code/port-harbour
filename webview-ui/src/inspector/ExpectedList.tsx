import { countPresent, presenceLabel, type ExpectedPort } from "../../../src/expected";
import { berthKey, keyAt, type Conn } from "../types";
import { vscode } from "../vscode";
import { NEON, portColor } from "./colors";
import { ActionButton, DetailRow, Section } from "./controls";
import { RowButton } from "./RowButton";

// No red: in the morning nothing is up yet, and that is no fault.
const STATE_COLORS: Record<NonNullable<ExpectedPort["now"]>["is"], string> = {
  up: NEON.green, unclear: NEON.text, taken: NEON.orange, missing: NEON.dim
};
const START_COLORS: Record<NonNullable<ExpectedPort["start"]>["is"], string> = {
  coming: NEON.yellow, silent: NEON.yellow, ended: NEON.orange
};

/** How the words on whoever is there or on the way are coloured. */
export function presenceColor({ now, start }: ExpectedPort) {
  if (!now) return NEON.dim;
  return start ? START_COLORS[start.is] : STATE_COLORS[now.is];
}

/** Those whose port, name, folder or state contains lower-case `query`. */
function filterExpected(expected: readonly ExpectedPort[], query: string) {
  return expected.filter((entry) =>
    [String(entry.port), namesOf(entry), presenceLabel(entry)].some((field) => field.toLowerCase().includes(query)));
}

/** What a project calls its port, and which project that is where the window has several. */
export function namesOf({ label, folder }: ExpectedPort) {
  return [label, folder].filter(Boolean).join(" · ");
}

/** How many of all are there, above those that the filter leaves. */
export function ExpectedSection({ expected, query, ...list }: ListProps & { query: string }) {
  const shown = filterExpected(expected, query);
  const present = countPresent(expected);
  return shown.length > 0 && (
    <Section title={`EXPECTED (${present === undefined ? "" : `${present} of `}${expected.length})`} color={NEON.cyan}>
      <StartMissing expected={expected} />
      <div role="group" aria-label="Expected ports"><ExpectedList expected={shown} {...list} /></div>
    </Section>
  );
}

/** Opens a list in VS Code, where each port can be ticked. */
function StartMissing({ expected }: { expected: readonly ExpectedPort[] }) {
  const missing = expected.filter(({ now }) => now?.is === "missing");
  return missing.length > 0 && (
    <div className="row-actions">
      <ActionButton
        label="Start missing…"
        disabled={missing.every(({ start }) => start?.is === "coming")}
        onClick={() => vscode().postMessage({ type: "startMissing" })}
      />
    </div>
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
        <DetailRow key={i} label="expected" value={namesOf(entry) || "Yes"} color={NEON.cyan} />
      ))}
      {taken.map(({ label, folder }, i) => (
        <p key={i} style={{ color: NEON.orange, margin: "4px 0 8px", overflowWrap: "anywhere" }}>
          Taken: {label || "another server"} is expected here{folder && ` by ${folder}`}.
          {free !== undefined && i === taken.length - 1 && ` ${free} is free.`}
        </p>
      ))}
      {free !== undefined && (
        <div className="row-actions">
          <ActionButton label={`Copy free port ${free}`} onClick={() => vscode().postMessage({ type: "copyFree", port })} />
        </div>
      )}
    </>
  );
}

/** Each port that the projects expect, and who is there. */
export function ExpectedList({ expected, conns, selectedKey, chosenRef, onSelect }: ListProps) {
  return (
    <>
      {expected.map((entry) => {
        const { port, label, folder, now } = entry;
        const key = berthKey(port, folder);
        const chosen = keyAt(entry, conns) === selectedKey;
        const isEmpty = !now || now.is === "missing";
        return (
          <RowButton
            key={key}
            columns="5ch minmax(0, 1fr)"
            chosen={chosen}
            buttonRef={chosen ? chosenRef : undefined}
            onClick={() => onSelect(key)}
          >
            <span style={{ color: isEmpty ? NEON.dim : portColor(port) }}>{port}</span>
            {/* What does not fit beside the name goes below it. */}
            <span style={{ display: "flex", flexWrap: "wrap", columnGap: 10, overflowWrap: "anywhere" }}>
              {(label || folder) && (
                <span style={{ flex: "1 1 12ch", color: NEON.cyan }}>
                  {label}{folder && <span style={{ color: NEON.dim }}>{label && " · "}{folder}</span>}
                </span>
              )}
              <span style={{ color: presenceColor(entry) }}>{presenceLabel(entry)}</span>
            </span>
          </RowButton>
        );
      })}
    </>
  );
}
