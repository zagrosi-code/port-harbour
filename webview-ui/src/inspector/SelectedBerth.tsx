import { presenceLabel, type ExpectedPort } from "../../../src/expected";
import { expectedShown } from "../state";
import { vscode } from "../vscode";
import { FreePort, namesOf } from "./ExpectedList";
import { PortHead } from "./PortHead";
import { StartControls } from "./StartControls";

/** The details of an expected port that nobody listens at, as far as the last scan could see, and what starts its server. */
export function SelectedBerth({ entry, expected, onClear }: {
  entry: ExpectedPort;
  /** All that are expected, since several folders can expect this port. */
  expected: readonly ExpectedPort[];
  onClear: () => void;
}) {
  const { port } = entry;
  const here = expected.filter((one) => one.port === port);
  return (
    <>
      <PortHead sitter={{ port, expected: here }} {...expectedShown(entry)} name={namesOf(entry)} />
      {here.filter((one) => one === entry || one.now?.is === "missing").map((one) => (
        <div key={one.folder ?? ""}>
          <p>
            {here.length > 1 && namesOf(one) && `${namesOf(one)}: `}{presenceLabel(one)}.
            {one.now?.is === "missing" && !one.starter && " A VS Code task or a Compose service can start it."}
          </p>
          <FreePort {...one} />
          <StartControls entry={one} />
        </div>
      ))}
      <div className="row-actions">
        <button onClick={() => vscode().postMessage({ type: "openExpected" })}>Open setting</button>
        <button onClick={onClear}>Back to list</button>
      </div>
    </>
  );
}
