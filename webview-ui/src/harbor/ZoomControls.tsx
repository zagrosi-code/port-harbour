interface Props {
  zoomBy: (step: number) => void;
  reset: () => void;
}

export function ZoomControls({ zoomBy, reset }: Props) {
  return (
    <div
      className="zoom-controls"
      style={{
        position: "absolute",
        right: 8,
        display: "flex",
        gap: 4,
        background: "rgba(20,12,40,0.7)",
        border: "1px solid #2a1452",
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
  border: "1px solid #ff00aa",
  color: "#ff00aa",
  width: 22,
  height: 22,
  fontSize: 14,
  cursor: "pointer",
  fontFamily: "inherit",
  padding: 0
};
