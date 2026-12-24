import { runRowAction } from "./actions";
import type { Harbour } from "./harbour";
import { resolveAction } from "./rows";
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
  // A question that VS Code draws leaves the keyboard outside the page that asked.
  const answered = () => harbour.views.focus(view);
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
      const request = resolveAction(harbour.scanner.live, message, message.action);
      if (request) void runRowAction(request.row, request.action, harbour.stopper, answered);
      break;
    }
    case "containerAction":
      void harbour.quay.act(message, answered);
      break;
  }
}
