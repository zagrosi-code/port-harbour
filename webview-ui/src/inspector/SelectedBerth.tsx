import { presenceLabel, type ExpectedPort } from "../../../src/expected";
import { vscode } from "../vscode";
import { NEON } from "./colors";
import { ActionButton, DetailRow, Section, btnStyle } from "./controls";
import { ExpectedHere } from "./ExpectedList";

/** The details of an expected port that nobody listens at. */
export function SelectedBerth({ entry, expected, onClear }: {
  entry: ExpectedPort;
  /** All that are expected, since several folders can expect this port. */
  expected: readonly ExpectedPort[];
  onClear: () => void;
}) {
  const { port, now } = entry;
  return (
    <Section title="SELECTED" color={NEON.yellow}>
      <div className="row-actions">
        <ActionButton label="Open setting" onClick={() => vscode().postMessage({ type: "openExpected" })} />
      </div>
      <DetailRow label="port" value={String(port)} />
      <ExpectedHere port={port} expected={expected} />
      <p style={{ color: NEON.dim, margin: "4px 0 8px" }}>
        {presenceLabel(entry)}.
        {now?.is === "missing" && " Port Harbour starts no servers, so start this one the way you always do."}
      </p>
      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
        <button onClick={onClear} style={btnStyle(NEON.dim)}>Clear</button>
      </div>
    </Section>
  );
}
