import { Pixels } from "../pixels";
import { SIGNS, STATE_WORDS } from "../signs";
import type { PortState } from "../state";

/** A port in a list: the sign of its state, its number, whose it is, the state in a word, and what else there is to say. */
export function StateRow({ port, state, name, whose, word, answer, more, description, chosen, buttonRef, onClick, onFocus, onBlur }: {
  port: number;
  state?: PortState;
  name?: string;
  whose?: string;
  /** Instead of the plain word for the state */
  word?: string;
  /** What somebody came here to read, each part on a line of its own */
  answer?: readonly string[];
  /** What is good to know besides, in a smaller hand */
  more?: React.ReactNode;
  /** What a screen reader says after all of this */
  description?: string;
  chosen: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  return (
    <button
      ref={buttonRef} data-anchor className="row" aria-pressed={chosen} aria-description={description}
      onClick={onClick} onFocus={onFocus} onBlur={onBlur}
    >
      {state ? <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} /> : <span />}
      <b>{port}</b>
      <span className="name" title={[name, whose].filter(Boolean).join(" · ")}>
        {name}{whose && <span>{name && " · "}{whose}</span>}
      </span>
      <span className="state">{word ?? (state && STATE_WORDS[state])}</span>
      {answer?.map((part) => <span key={part} className="answer">{part}</span>)}
      {more && <span className="more">{more}</span>}
    </button>
  );
}

export const SIGN_SCALE = 2;
