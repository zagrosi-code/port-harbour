import { useMemo } from "react";
import { presenceLabel, type ExpectedPort } from "../../src/expected";
import { isListener } from "../../src/listeners";
import { namesOf } from "./inspector/ExpectedList";
import { startable, StartControls } from "./inspector/StartControls";
import { Pixels } from "./pixels";
import { SIGNS } from "./signs";
import { expectedShown } from "./state";
import { chosenAt, type Selection, type Snapshot } from "./types";

/** Stands in the sky of the picture and starts the server of the chosen berth, for each folder that expects one there. */
export function BerthBar({ snapshot, expected, selection }: {
  snapshot: Snapshot | null;
  expected: readonly ExpectedPort[];
  selection: Selection;
}) {
  const { conn, berth } = useMemo(
    () => chosenAt(selection.key, snapshot?.conns ?? [], expected), [snapshot, expected, selection]
  );
  const port = conn && !isListener(conn) ? undefined : conn?.port ?? berth?.port;
  const entries = port === undefined ? [] : startable(port, expected);
  if (!entries.length) return null;
  return (
    <div className="berth-bar" data-own-anchor role="group" aria-label={`Berth of port ${port}`} tabIndex={-1}>
      {entries.map((entry) => {
        const { state } = expectedShown(entry, conn);
        return (
          <div key={entry.folder ?? ""}>
            <p>
              {state && <Pixels picture={SIGNS[state]} />}
              <strong>{port}</strong> {namesOf(entry)} <span className="dim">{presenceLabel(entry)}</span>
            </p>
            <StartControls entry={entry} />
          </div>
        );
      })}
    </div>
  );
}
