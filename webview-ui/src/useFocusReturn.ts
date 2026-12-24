import { useEffect } from "react";

/**
 * Keeps the keyboard where it was. VS Code empties the focus of a page that loses it, as to a question, and a scan can
 * remove the focused control, such as Stop on what has stopped. Then the nearest `data-anchor` before it takes over.
 */
export function useFocusReturn() {
  useEffect(() => {
    /** The focused control, then the anchors before it, the nearest first. */
    let trail: HTMLElement[] = [];
    const remember = ({ target }: Event) => {
      if (!(target instanceof HTMLElement)) return;
      const anchors = [...document.querySelectorAll<HTMLElement>("[data-anchor]")]
        .filter((anchor) => anchor.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
      trail = [target, ...anchors.reverse()];
    };
    // A click beside the control, as on the scene, takes the focus away for good.
    const forget = ({ target }: Event) => { if (target instanceof Node && !trail[0]?.contains(target)) trail = []; };
    const restore = (options?: FocusOptions) => {
      if (document.activeElement === document.body) trail.find(({ isConnected }) => isConnected)?.focus(options);
    };
    // The page comes back as it was left, so it must not scroll.
    const comeBack = () => restore({ preventScroll: true });
    const removed = new MutationObserver(() => {
      // While the editor or a question has the keyboard, this waits until it comes back.
      if (trail.length && !trail[0].isConnected && document.hasFocus()) restore();
    });
    document.addEventListener("focusin", remember);
    document.addEventListener("pointerdown", forget);
    window.addEventListener("focus", comeBack);
    removed.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", remember);
      document.removeEventListener("pointerdown", forget);
      window.removeEventListener("focus", comeBack);
      removed.disconnect();
    };
  }, []);
}
