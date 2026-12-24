import { NEON } from "./colors";

/** A row of a list that can be chosen. Its details open above the list. */
export function RowButton({ columns, chosen, buttonRef, onClick, children }: {
  columns: string;
  chosen: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      ref={buttonRef}
      data-anchor
      onClick={onClick}
      aria-pressed={chosen}
      style={{
        display: "grid",
        gridTemplateColumns: columns,
        alignItems: "baseline",
        width: "100%",
        columnGap: 10,
        rowGap: 2,
        padding: "4px 6px",
        marginBottom: 2,
        background: chosen ? "#1f0f4a" : "transparent",
        border: `1px solid ${chosen ? NEON.pink : "transparent"}`,
        color: NEON.text,
        cursor: "pointer",
        fontFamily: "inherit",
        fontSize: 11,
        textAlign: "left"
      }}
    >
      {children}
    </button>
  );
}
