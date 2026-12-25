import { presenceLabel, type ExpectedPort } from "../../../src/expected";
import { vscode } from "../vscode";
import { NEON } from "./colors";
import { DetailRow, Section, btnStyle } from "./controls";
import { ExpectedHere } from "./ExpectedList";
import { StartControls } from "./StartControls";

/** The details of an expected port that nobody listens at, and what starts its server. */
export function SelectedBerth({ entry, expected, onClear }: {
  entry: ExpectedPort;
  /** All that are expected, since several folders can expect this port. */
  expected: readonly ExpectedPort[];
  onClear: () => void;
}) {
  const { port } = entry;
  const here = expected.filter((one) => one.port === port);
  return (
    <Section title="SELECTED" color={NEON.yellow}>
      <DetailRow label="port" value={String(port)} />
      <ExpectedHere port={port} expected={expected} />
      {here.filter((one) => one === entry || one.now?.is === "missing").map((one) => (
        <div key={one.folder ?? ""}>
          <p style={{ color: NEON.dim, margin: "4px 0 8px", overflowWrap: "anywhere" }}>
            {here.length > 1 && one.folder && `${one.folder}: `}{presenceLabel(one)}.
            {one.now?.is === "missing" && !one.starter && " A VS Code task or a Compose service can start it."}
          </p>
          <StartControls entry={one} />
        </div>
      ))}
      <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
        <button onClick={() => vscode().postMessage({ type: "openExpected" })} style={btnStyle(NEON.dim)}>Open setting</button>
        <button onClick={onClear} style={btnStyle(NEON.dim)}>Clear</button>
      </div>
    </Section>
  );
}
