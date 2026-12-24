import { runRowAction } from "./actions";
import type { Harbour } from "./harbour";
import { findRow } from "./listeners";
import { rowActions } from "./rows";
import type { HarbourView } from "./views";

/** Answers one message from a mounted view. Its content is untrusted. */
export function handleWebviewMessage(harbour: Harbour, view: HarbourView, received: unknown) {
  if (!received || typeof received !== "object") return;
  const message = received as Record<string, unknown>;
  // A closed harbour answers only these two.
  if (message.type === "syncControls") {
    harbour.sendControls(view);
    return;
  }
  if (message.type === "reopen") {
    harbour.reopen();
    harbour.ensureScanners();
    return;
  }
  if (harbour.isClosed) return;
  switch (message.type) {
    case "mute":
      if (typeof message.muted === "boolean") void harbour.setMuted(message.muted);
      break;
    case "close":
      harbour.close();
      break;
    case "markForward":
      harbour.scanner.mark(message);
      break;
    case "ready":
      harbour.replay(view);
      break;
    case "restartScanner":
      harbour.scanner.start();
      break;
    case "rowAction": {
      const { snapshot } = harbour.scanner;
      const row = snapshot && findRow(snapshot, message);
      const action = row && rowActions(row, snapshot.conns).find((offered) => offered === message.action);
      if (action) void runRowAction(row, action, harbour.stopper);
      break;
    }
  }
}
