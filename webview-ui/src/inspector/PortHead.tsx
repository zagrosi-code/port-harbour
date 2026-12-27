import { Pixels } from "../pixels";
import { SIGNS, STATE_WORDS } from "../signs";
import type { PortState } from "../state";
import { SIGN_SCALE } from "./StateRow";

/** The head of what is chosen: its port, whose it is and its state. */
export function PortHead({ port, state, name, whose, word = state && STATE_WORDS[state] }: {
  port: number;
  /** None if nobody can tell. */
  state?: PortState;
  name?: string;
  whose?: string;
  /** Instead of the plain word for the state */
  word?: string;
}) {
  return (
    <div className="plate">
      <div>
        <h2>{port}</h2>
        <p>{[name, whose].filter(Boolean).join(" · ")}</p>
        {word && <p className="state">{state && <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} />}{word}</p>}
      </div>
    </div>
  );
}
