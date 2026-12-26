import { fields, type Fields } from "../../src/fields";
import type { LogRequest, WebviewMessage } from "./types";

/** The name in the session of the window for what the page keeps. */
const SESSION = "harbour";

interface VsCodeApi {
  postMessage(msg: WebviewMessage | LogRequest): void;
  setState(state: unknown): void;
  getState(): unknown;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

let cached: VsCodeApi | undefined;

export function vscode(): VsCodeApi {
  if (cached) return cached;
  if (typeof window !== "undefined" && window.acquireVsCodeApi) {
    cached = window.acquireVsCodeApi();
  } else {
    cached = {
      postMessage: (m) => console.log("[mock postMessage]", m),
      setState: () => {},
      getState: () => undefined
    };
  }
  return cached;
}

/** What the page has kept. A tab that has taken the place of another has no state yet, but they share the session. */
function kept(): Fields {
  const state = vscode().getState();
  if (state) return fields(state);
  try {
    return fields(JSON.parse(sessionStorage.getItem(SESSION) ?? "{}"));
  } catch {
    return {};
  }
}

export function loadPersistedState<T>(key: string, fallback: T): T {
  const state = kept();
  return key in state ? state[key] as T : fallback;
}

export function savePersistedState(key: string, value: unknown) {
  const state = { ...kept(), [key]: value };
  vscode().setState(state);
  try {
    sessionStorage.setItem(SESSION, JSON.stringify(state));
  } catch {
    // Without a session the next tab starts anew, and this one has its state.
  }
}
