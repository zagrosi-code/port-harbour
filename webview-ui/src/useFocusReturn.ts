import { useEffect } from "react";

/**
 * Keeps the keyboard where it was. VS Code empties the focus of a page that loses it, as to a question, and a scan can
 * remove the focused control, such as Stop on what has stopped. Then the nearest `data-anchor` before it takes over,
 * or the first of the page if another one was drawn, as by Close.
 */
export function useFocusReturn() {
  useEffect(keepFocus, []);
}

/** Gives the keyboard to a control that has come into sight late, unless somebody has taken it elsewhere meanwhile. */
export function focusLate(control?: HTMLElement | null) {
  if (document.hasFocus() && document.activeElement === document.body) control?.focus();
}

/** Runs until what it returns is called. */
export function keepFocus() {
  /** The focused control, then the anchors before it, the nearest first. */
  let trail: HTMLElement[] = [];
  const remember = ({ target }: Event) => {
    if (!(target instanceof HTMLElement)) return;
    const anchors = [...document.querySelectorAll<HTMLElement>("[data-anchor]")]
      .filter((anchor) => anchor.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
    trail = [target, ...anchors.reverse()];
  };
  const isLost = () => document.activeElement === document.body;
  // A press beside every control, as on the scene, takes the focus away for good, and one on a scrollbar leaves it.
  // The browser moves the focus only after this event. While VS Code has the keyboard, a press says nothing about it.
  const forget = () => setTimeout(() => { if (document.hasFocus() && isLost()) trail = []; });
  const restore = (options?: FocusOptions) => {
    if (!trail.length || !isLost()) return;
    const heir = trail.find(({ isConnected }) => isConnected) ?? document.querySelector<HTMLElement>("[data-anchor]");
    heir?.focus(options);
  };
  // The page comes back as it was left, so it must not scroll.
  const comeBack = () => restore({ preventScroll: true });
  const removed = new MutationObserver(() => {
    // While the editor or a question has the keyboard, this waits until it comes back.
    if (trail.length && !trail[0].isConnected && document.hasFocus()) restore();
  });
  document.addEventListener("focusin", remember);
  document.addEventListener("mousedown", forget);
  window.addEventListener("focus", comeBack);
  removed.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("focusin", remember);
    document.removeEventListener("mousedown", forget);
    window.removeEventListener("focus", comeBack);
    removed.disconnect();
  };
}
