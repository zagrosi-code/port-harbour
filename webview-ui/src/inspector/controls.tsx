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
      <div
        style={{
          color,
          letterSpacing: 2,
          fontWeight: 700,
          marginBottom: 6,
          fontSize: 11,
          borderBottom: `1px solid ${color}55`,
          paddingBottom: 2
        }}
      >
        {title}
      </div>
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
      onClick={onChange}
      style={{
        display: "flex",
        width: "100%",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "3px 6px",
        marginBottom: 2,
        background: "transparent",
        border: `1px solid ${on ? color : "#2a1452"}`,
        color: NEON.text,
        cursor: "pointer",
        fontFamily: "inherit",
        fontSize: 11,
        textAlign: "left"
      }}
    >
      <span style={{ color: on ? color : NEON.dim }}>{label}</span>
      <span style={{ color: on ? color : NEON.dim }}>{on ? "ON" : "OFF"}</span>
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
      <span style={{ color: color || NEON.text, wordBreak: "break-all" }}>{value}</span>
    </div>
  );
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

/** Says what it waits for instead of acting. `disabled` would drop the focus. */
export function ActionButton({ label, waiting, style, onClick }: {
  label: string;
  waiting?: string;
  style?: React.CSSProperties;
  onClick: () => void;
}) {
  return (
    <button aria-disabled={Boolean(waiting)} style={style} onClick={() => { if (!waiting) onClick(); }}>
      {waiting ?? label}
    </button>
  );
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}
