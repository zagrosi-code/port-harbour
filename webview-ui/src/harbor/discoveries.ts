import { useSyncExternalStore } from "react";

let discoveries: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export function discover(key: string) {
  if (discoveries.has(key)) return;
  discoveries = new Set([...discoveries, key]);
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useDiscoveries() {
  return useSyncExternalStore(subscribe, () => discoveries);
}
