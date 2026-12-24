import { useSyncExternalStore } from "react";

// How the harbour is asked to look: by the system, and by VS Code, which says so on the body of the page.

const reducedMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;

/** Whether nothing may move by itself. The system can ask for that, VS Code can, and so can the setting "pause world". */
export function isStill(paused = false) {
  return paused || Boolean(reducedMotion?.matches) || bodyIs("vscode-reduce-motion");
}

export function useStill(paused = false) {
  const read = () => isStill(paused);
  return useSyncExternalStore(subscribe, read, read);
}

function bodyIs(kind: string) {
  return typeof document !== "undefined" && document.body.classList.contains(kind);
}

/** Tells of every change, so that nothing has to be loaded again. */
function subscribe(notify: () => void) {
  const theme = new MutationObserver(notify);
  theme.observe(document.body, { attributes: true });
  reducedMotion?.addEventListener("change", notify);
  return () => {
    theme.disconnect();
    reducedMotion?.removeEventListener("change", notify);
  };
}
