interface Props {
  zoomBy: (step: number) => void;
  reset: () => void;
}

/** How much of the picture's right edge they take, with a gap on both sides. */
export const ZOOM_CONTROLS_WIDTH = 100;

export function ZoomControls({ zoomBy, reset }: Props) {
  return (
    <div
      className="zoom-controls"
      style={{
        position: "absolute",
        right: 8,
        display: "flex",
        gap: 4,
        background: "var(--glass)",
        border: "1px solid var(--line)",
        padding: 4,
        borderRadius: 2,
        zIndex: 5
      }}
    >
      <button aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(-0.25)} style={buttonStyle}>
        −
      </button>
      <button aria-label="Reset zoom" title="Reset zoom" onClick={reset} style={buttonStyle}>
        ⟲
      </button>
      <button aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(0.25)} style={buttonStyle}>
        +
      </button>
    </div>
  );
}

const buttonStyle: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--pink)",
  color: "var(--pink)",
  width: 22,
  height: 22,
  fontSize: 14,
  cursor: "pointer",
  fontFamily: "inherit",
  padding: 0
};
