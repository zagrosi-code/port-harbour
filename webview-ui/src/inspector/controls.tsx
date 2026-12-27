import { CHEVRON, Pixels, SWITCH } from "../pixels";
import type { Tone } from "./tones";

export function Section({ title, action, children }: {
  title: string;
  /** What can be done with all of it, or what else there is to say about it */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="section">
      <header>
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export function StatRow({ label, value }: { label: string; value: number | string }) {
  return <div className="stat"><span>{label}</span>{value}</div>;
}

export function ToggleRow({ label, on, onChange }: { label: string; on: boolean; onChange: () => void }) {
  return (
    <button className="toggle" aria-pressed={on} onClick={onChange}>
      <span>{label}</span>
      <small aria-hidden="true">{on ? "On" : "Off"}</small>
      <Pixels picture={SWITCH[on ? "on" : "off"]} scale={2} />
    </button>
  );
}

/** One choice of a few, all in sight. The browser moves it with the arrow keys. */
export function ChoiceRow<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option}>
          <input type="radio" name={label} checked={option === value} onChange={() => onChange(option)} />
          {option}
        </label>
      ))}
    </fieldset>
  );
}

export function DetailRow({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return <div className="detail"><span>{label}</span><span className={tone}>{value}</span></div>;
}

/** A sentence about the rows above it. */
export function Note({ children }: { children: React.ReactNode }) {
  return <p className="note">{children}</p>;
}

/** Disabled, it does nothing but keeps the focus, which the attribute `disabled` would drop. */
export function ActionButton({ label, title, primary, danger, disabled = false, onClick }: {
  label: string;
  /** The one thing to do here */
  primary?: boolean;
  /** Ends something */
  danger?: boolean;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const kind = primary ? "primary" : danger ? "danger" : undefined;
  return (
    <button title={title} className={disabled ? undefined : kind} aria-disabled={disabled} onClick={() => { if (!disabled) onClick(); }}>
      {label}
    </button>
  );
}

/** Narrows the list below it, and takes the keyboard over when everything before the focus is gone. */
export function FilterInput({ label, placeholder, value, onChange }: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      className="filter"
      data-anchor
      type="text"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function ScopeButtons<T extends string>({ label, scopes, counts, value, onChange }: {
  label: string;
  scopes: readonly T[];
  /** How many each would show, where that is worth telling. */
  counts?: Partial<Record<T, number>>;
  value: T;
  onChange: (scope: T) => void;
}) {
  return (
    <div className="scopes" role="group" aria-label={label}>
      {scopes.map((scope) => (
        <button key={scope} aria-pressed={scope === value} onClick={() => onChange(scope)}>
          {scope}{counts?.[scope] !== undefined && ` ${counts[scope]}`}
        </button>
      ))}
    </div>
  );
}

/** Turns with the `aria-expanded` of the button around it. */
export function Chevron() {
  return <Pixels picture={CHEVRON} className="chevron" />;
}
