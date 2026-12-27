import type { ExpectedPort } from "../../../src/expected";
import { vscode } from "../vscode";
import { ActionButton } from "./controls";

/** Those at a port with something to press: one whose server can be started, or one whose task has a terminal. */
export function startable(port: number, expected: readonly ExpectedPort[]) {
  return expected.filter((entry) => entry.port === port && (entry.now?.is === "missing" || entry.hasTerminal));
}

/**
 * Starts the server of an expected port, by the name of what the user has picked for it, and leads to the terminal of its
 * task. The page only points at the port. What runs is up to the host.
 */
export function StartControls({ entry }: { entry: ExpectedPort }) {
  const { port, folder, now, starter, start, hasTerminal } = entry;
  const place = { port, ...(folder && { folder }) };
  const isMissing = now?.is === "missing";
  return (
    <div className="row-actions" {...(folder && { role: "group", "aria-label": folder })}>
      {/* It keeps its place and the keyboard while its server is on its way, and never turns into another control. */}
      {isMissing && (
        <ActionButton
          label={starter ? `Start ${starter}` : "Start…"}
          primary
          disabled={start?.is === "coming"}
          onClick={() => vscode().postMessage({ type: "start", ...place, ...(starter && { starter }) })}
        />
      )}
      {isMissing && starter && (
        <ActionButton label="Start with…" onClick={() => vscode().postMessage({ type: "chooseStart", ...place })} />
      )}
      {hasTerminal && (
        <ActionButton label="Show task terminal" onClick={() => vscode().postMessage({ type: "showTerminal", ...place })} />
      )}
    </div>
  );
}
