import { NEON } from "./colors";

export function Section({
  title,
  color,
  children
}: {
  title: string;
  color: string;
  children: React.ReactNode;
}) {
  return (
    <section style={{ marginBottom: 14 }}>
      <h2
        style={{
          color,
          letterSpacing: 2,
          fontWeight: 700,
          margin: "0 0 6px",
          fontSize: 11,
          borderBottom: `1px solid color-mix(in srgb, ${color} var(--title-line), transparent)`,
          paddingBottom: 2
        }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

export function StatRow({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <span style={{ color: NEON.dim }}>{label}</span>
      <span style={{ color, fontWeight: 700 }}>{value}</span>
    </div>
  );
}

export function ToggleRow({
  label,
  on,
  onChange,
  color
}: {
  label: string;
  on: boolean;
  onChange: () => void;
  color: string;
}) {
  return (
    <button
      aria-pressed={on}
      onClick={onChange}
      style={{
        display: "flex",
        width: "100%",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "3px 6px",
        marginBottom: 2,
        background: "transparent",
        border: `1px solid ${on ? color : NEON.border}`,
        color: NEON.text,
        cursor: "pointer",
        fontFamily: "inherit",
        fontSize: 11,
        textAlign: "left"
      }}
    >
      <span style={{ color: on ? color : NEON.dim }}>{label}</span>
      <span aria-hidden="true" style={{ color: on ? color : NEON.dim }}>{on ? "ON" : "OFF"}</span>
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
      <legend style={{ color: NEON.dim }}>{label}</legend>
      {options.map((option) => (
        <label key={option}>
          <input type="radio" name={label} checked={option === value} onChange={() => onChange(option)} />
          {option}
        </label>
      ))}
    </fieldset>
  );
}

export function DetailRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <span style={{ color: NEON.dim, flex: "0 0 9ch" }}>{label}</span>
      <span style={{ color: color || NEON.text, overflowWrap: "anywhere" }}>{value}</span>
    </div>
  );
}

/** A sentence about the rows above it. */
export function Note({ color = NEON.dim, children }: { color?: string; children: React.ReactNode }) {
  return <p style={{ color, margin: "4px 0 8px", overflowWrap: "anywhere" }}>{children}</p>;
}

export function btnStyle(color: string): React.CSSProperties {
  return {
    flex: 1,
    background: "transparent",
    border: `1px solid ${color}`,
    color,
    padding: "5px 8px",
    fontSize: 11,
    letterSpacing: 1,
    cursor: "pointer",
    fontFamily: "inherit",
    textTransform: "uppercase" as const
  };
}

/** Disabled, it does nothing but keeps the focus, which the attribute `disabled` would drop. */
export function ActionButton({ label, title, disabled = false, style, onClick }: {
  label: string;
  title?: string;
  disabled?: boolean;
  style?: React.CSSProperties;
  onClick: () => void;
}) {
  return (
    <button
      title={title}
      aria-disabled={disabled}
      style={disabled ? { ...style, color: NEON.dim, border: `1px dashed ${NEON.dim}`, cursor: "default" } : style}
      onClick={() => { if (!disabled) onClick(); }}
    >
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
      data-anchor
      type="text"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{
        width: "100%",
        background: "transparent",
        border: `1px solid ${NEON.dim}`,
        color: NEON.text,
        fontFamily: "inherit",
        fontSize: 11,
        padding: "4px 8px",
        marginBottom: 8
      }}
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
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="m2.5 1 3 3-3 3" />
    </svg>
  );
}
