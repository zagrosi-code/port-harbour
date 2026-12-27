import { Pixels } from "../pixels";
import { SIGNS } from "../signs";
import { wordOf, type Shown } from "../state";

/** A port in a list: the sign of its state, its number, whose it is, the state in a word, and what else there is to say. */
export function StateRow({ berth, port, state, name, whose, word, answer, more, description, chosen, buttonRef, onClick, onFocus, onBlur }: {
  /** The expected port that it stands for, or "" for any other listener. The keyboard follows a port by it from list to list. */
  berth?: string;
  port: number;
  name?: string;
  whose?: string;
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
} & Shown) {
  return (
    <button
      ref={buttonRef} data-anchor data-port={port} data-berth={berth} className="row" aria-pressed={chosen} aria-description={description}
      onClick={onClick} onFocus={onFocus} onBlur={onBlur}
    >
      {state ? <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} /> : <span />}
      <b>{port}</b>
      <span className="name" title={[name, whose].filter(Boolean).join(" · ")}>
        {name}{whose && <span>{name && " · "}{whose}</span>}
      </span>
      <span className="state">{wordOf({ state, word })}</span>
      {answer?.map((part) => <span key={part} className="answer">{part}</span>)}
      {more && <span className="more">{more}</span>}
    </button>
  );
}

export const SIGN_SCALE = 2;
