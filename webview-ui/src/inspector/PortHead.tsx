import type { Sitter } from "../harbor/portrait";
import { Pixels } from "../pixels";
import { Portrait } from "../Portrait";
import { SIGNS } from "../signs";
import { wordOf, type Shown } from "../state";
import { SIGN_SCALE } from "./StateRow";

/** The head of what is chosen: how it lies in the harbour, its port, whose it is and its state. */
export function PortHead({ sitter, name, whose, state, word }: { sitter: Sitter; name?: string; whose?: string } & Shown) {
  const said = wordOf({ state, word });
  return (
    <div className="plate">
      <Portrait {...sitter} />
      <div>
        <h2>{sitter.port}</h2>
        <p>{[name, whose].filter(Boolean).join(" · ")}</p>
        {said && <p className="state">{state && <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} />}{said}</p>}
      </div>
    </div>
  );
}
