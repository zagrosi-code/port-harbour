import { PIXEL_H, PIXEL_W } from "./palette";
import type { useKeyboard } from "./keyboard";
import { SIGHT_KINDS, wordsOf } from "./sights";
import type { useView } from "./view";

type Props = ReturnType<typeof useKeyboard>["list"] & Pick<ReturnType<typeof useView>, "panX" | "panY" | "zoom"> & {
  selectedKey: string | null;
};

/** What the picture shows, for the keyboard and for screen readers. It lies over the picture and lets the mouse through. */
export function SightList({
  listRef, options, sights, stop, selectedKey, panX, panY, zoom, onPress, onReach, onBlur, onKeyDown
}: Props) {
  if (!sights.length) return null;
  return (
    <div
      ref={listRef}
      className="sights"
      role="listbox"
      aria-label="Harbour"
      style={{ left: panX, top: panY, height: `${100 * zoom}%`, aspectRatio: PIXEL_W / PIXEL_H }}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      {SIGHT_KINDS.map((kind) => {
        const members = sights.filter((sight) => sight.kind === kind);
        return members.length > 0 && (
          <div key={kind} role="group" aria-label={kind}>
            {members.map((sight) => (
              <div
                key={sight.key}
                ref={(option) => {
                  if (option) options.set(sight.key, option);
                  else options.delete(sight.key);
                }}
                role="option"
                aria-label={wordsOf(sight)}
                aria-selected={sight.key === selectedKey}
                tabIndex={sight.key === stop ? 0 : -1}
                onFocus={() => onReach(sight.key)}
                onClick={() => onPress(sight.key)}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
