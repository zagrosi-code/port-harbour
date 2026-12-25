import { runRowAction } from "./actions";
import { openSetting } from "./expectedSetting";
import type { Harbour } from "./harbour";
import { resolveAction } from "./rows";
import { choosePort, startExpected, startPort } from "./startPorts";
import { suggestPorts } from "./suggestions";
import { tidyUp } from "./tidy";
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
    harbour.tend();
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
      const request = resolveAction(harbour.scanner.live, harbour.quay.known, message, message.action);
      if (request) void runRowAction(harbour, request, answered);
      break;
    }
    case "tidyUp":
      void tidyUp(harbour, answered);
      break;
    case "containerAction":
      void harbour.quay.act(message, answered);
      break;
    case "exportLog":
      void harbour.log.export(message, answered);
      break;
    case "clearLog":
      harbour.log.clear();
      break;
    case "endWatch":
      if (typeof message.port === "number") harbour.lookout.end([message.port]);
      break;
    case "start":
      void startPort(harbour, message, answered);
      break;
    case "chooseStart":
      void choosePort(harbour, message, answered);
      break;
    case "startMissing":
      void startExpected(harbour, answered);
      break;
    case "showTerminal":
      harbour.starts.showTerminal(harbour.expectations.find(message));
      break;
    case "copyFree":
      void harbour.expectations.copyFree(message.port);
      break;
    case "suggestPorts":
      void suggestPorts(harbour, answered);
      break;
    case "openExpected":
      void openSetting();
      break;
  }
}
