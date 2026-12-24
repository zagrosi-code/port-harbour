import { useEffect, useRef } from "react";

const KONAMI_CODE = [
  "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"
];

/** Whether the harbour looks like an old television. The Konami code turns that on and off. */
export function useCrtMode() {
  const crtMode = useRef(false);
  useEffect(() => {
    const keys: string[] = [];
    const onKey = (event: KeyboardEvent) => {
      keys.push(event.key);
      if (keys.length > KONAMI_CODE.length) keys.shift();
      if (KONAMI_CODE.every((key, i) => key === keys[i])) {
        crtMode.current = !crtMode.current;
        keys.length = 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return crtMode;
}
