import { Pixels } from "../pixels";
import { SIGNS } from "../signs";
import { wordOf, type Shown } from "../state";
import { SIGN_SCALE } from "./StateRow";

/** The head of what is chosen: its port, whose it is and its state. */
export function PortHead({ port, name, whose, state, word }: { port: number; name?: string; whose?: string } & Shown) {
  const said = wordOf({ state, word });
  return (
    <div className="plate">
      <div>
        <h2>{port}</h2>
        <p>{[name, whose].filter(Boolean).join(" · ")}</p>
        {said && <p className="state">{state && <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} />}{said}</p>}
      </div>
    </div>
  );
}
