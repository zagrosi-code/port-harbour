import { useEffect } from "react";

/**
 * Keeps the keyboard where it was. VS Code empties the focus of a page that loses it, as to a question, and a scan can
 * remove the focused control, such as Stop on what has stopped. Then the nearest `data-anchor` before it takes over,
 * or the first of the page if another one was drawn, as by Close. A `data-own-anchor` does so for what it contains alone.
 */
export function useFocusReturn() {
  useEffect(keepFocus, []);
}

/** Gives the keyboard to a control that has come into sight late, unless somebody has taken it elsewhere meanwhile. */
export function focusLate(control?: HTMLElement | null) {
  if (document.hasFocus() && document.activeElement === document.body) control?.focus();
}

/** Leads the keyboard to what is offered for the choice, or else to the first anchor of the page. */
export function focusOffers() {
  giveTo(["[data-own-anchor]", "[data-anchor]"].map((anchor) => document.querySelector<HTMLElement>(anchor)));
}

/** Gives the keyboard to the first of them that takes it. One that is not drawn does not. */
function giveTo(controls: readonly (HTMLElement | null)[], options?: FocusOptions) {
  for (const control of controls) {
    control?.focus(options);
    if (control && document.activeElement === control) return;
  }
}

/** Runs until what it returns is called. */
export function keepFocus() {
  /** The focused control, then its own anchor and the others before it, the nearest first. */
  let trail: HTMLElement[] = [];
  const follow = (control: HTMLElement) => {
    const anchors = [...document.querySelectorAll<HTMLElement>("[data-anchor]")]
      .filter((anchor) => anchor.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING);
    const own = control.closest<HTMLElement>("[data-own-anchor]");
    trail = [control, ...(own ? [own] : []), ...anchors.reverse()];
  };
  const remember = ({ target }: Event) => { if (target instanceof HTMLElement) follow(target); };
  const isLost = () => document.activeElement === document.body;
  // A press beside every control, as on the scene, takes the focus away for good, and one on a scrollbar leaves it.
  // The browser moves the focus only after this event. While VS Code has the keyboard, a press says nothing about it.
  const forget = () => setTimeout(() => { if (document.hasFocus() && isLost()) trail = []; });
  const restore = (options?: FocusOptions) => {
    if (!trail.length || !isLost()) return;
    giveTo([...trail.filter(({ isConnected }) => isConnected), document.querySelector<HTMLElement>("[data-anchor]")], options);
  };
  // The page comes back as it was left, so it must not scroll.
  const comeBack = () => restore({ preventScroll: true });
  const changed = new MutationObserver(() => {
    if (!trail.length) return;
    // A scan can also put others before it, as in an order by load.
    if (trail[0].isConnected) follow(trail[0]);
    // While the editor or a question has the keyboard, this waits until it comes back.
    else if (document.hasFocus()) restore();
  });
  document.addEventListener("focusin", remember);
  document.addEventListener("mousedown", forget);
  window.addEventListener("focus", comeBack);
  changed.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("focusin", remember);
    document.removeEventListener("mousedown", forget);
    window.removeEventListener("focus", comeBack);
    changed.disconnect();
  };
}
