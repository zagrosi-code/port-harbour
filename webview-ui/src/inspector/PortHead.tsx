import type { Sitter } from "../harbor/portrait";
import { Pixels } from "../pixels";
import { Portrait } from "../Portrait";
import { SIGNS, STATE_WORDS } from "../signs";
import type { PortState } from "../state";
import { SIGN_SCALE } from "./StateRow";

/** The head of what is chosen: how it lies in the harbour, its port, whose it is and its state. */
export function PortHead({ sitter, state, name, whose, word = state && STATE_WORDS[state] }: {
  sitter: Sitter;
  /** None if nobody can tell. */
  state?: PortState;
  name?: string;
  whose?: string;
  /** Instead of the plain word for the state */
  word?: string;
}) {
  return (
    <div className="plate">
      <Portrait {...sitter} />
      <div>
        <h2>{sitter.port}</h2>
        <p>{[name, whose].filter(Boolean).join(" · ")}</p>
        {word && <p className="state">{state && <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} />}{word}</p>}
      </div>
    </div>
  );
}
