import { presenceLabel, type ExpectedPort } from "../../../src/expected";
import { vscode } from "../vscode";
import { NEON } from "./colors";
import { ActionButton, DetailRow, Section, btnStyle } from "./controls";
import { ExpectedHere } from "./ExpectedList";

/** The details of an expected port that nobody listens at. */
export function SelectedBerth({ port, expected, onClear }: {
  port: number;
  expected: readonly ExpectedPort[];
  onClear: () => void;
}) {
  const entry = expected.find((entry) => entry.port === port);
  return (
    <Section title="SELECTED" color={NEON.yellow}>
      <div className="row-actions">
        <ActionButton label="Open setting" onClick={() => vscode().postMessage({ type: "openExpected" })} />
      </div>
      <DetailRow label="port" value={String(port)} />
      <ExpectedHere port={port} expected={expected} />
      {entry && (
        <p style={{ color: NEON.dim, margin: "4px 0 8px" }}>
          {presenceLabel(entry)}.
          {entry.now?.is === "missing" && " Port Harbour starts no servers, so start this one the way you always do."}
        </p>
      )}
      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
        <button onClick={onClear} style={btnStyle(NEON.dim)}>Clear</button>
      </div>
    </Section>
  );
}
