import { useEffect } from "react";

/** VS Code empties the focus of a page that loses the keyboard, as to a question. This gives it back to the same control. */
export function useFocusReturn() {
  useEffect(() => {
    let last: HTMLElement | null = null;
    const remember = ({ target }: Event) => { if (target instanceof HTMLElement) last = target; };
    // A click beside the control, as on the scene, takes the focus away for good.
    const forget = ({ target }: Event) => { if (target instanceof Node && !last?.contains(target)) last = null; };
    const restore = () => { if (document.activeElement === document.body) last?.focus({ preventScroll: true }); };
    document.addEventListener("focusin", remember);
    document.addEventListener("pointerdown", forget);
    window.addEventListener("focus", restore);
    return () => {
      document.removeEventListener("focusin", remember);
      document.removeEventListener("pointerdown", forget);
      window.removeEventListener("focus", restore);
    };
  }, []);
}
