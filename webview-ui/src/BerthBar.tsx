import { useMemo } from "react";
import { presenceLabel, type ExpectedPort } from "../../src/expected";
import { namesOf } from "./inspector/ExpectedList";
import { offersAt, StartControls } from "./inspector/StartControls";
import { Pixels } from "./pixels";
import { SIGNS } from "./signs";
import { expectedShown, wordOf } from "./state";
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
  const entries = offersAt({ conn, berth }, expected);
  if (!entries.length) return null;
  const { port } = entries[0];
  return (
    <div className="berth-bar" data-own-anchor role="group" aria-label={`Berth of port ${port}`} tabIndex={-1}>
      {entries.map((entry) => {
        const shown = expectedShown(entry, snapshot?.conns);
        return (
          <div key={entry.folder ?? ""}>
            <p>
              {shown.state && <Pixels picture={SIGNS[shown.state]} />}
              <strong>{port}</strong> <span className="dim">{namesOf(entry)}</span> {presenceLabel(entry)}
              {entry.now?.is === "up" && shown.state && ` · ${wordOf(shown)}`}
            </p>
            <StartControls entry={entry} />
          </div>
        );
      })}
    </div>
  );
}
