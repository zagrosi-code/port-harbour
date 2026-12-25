import { useEffect, useRef, useState } from "react";
import type { Change, Conn, HostMessage, LogMessage, WatchedPort } from "./types";

interface Heard {
  log: readonly Change[];
  watches: readonly WatchedPort[];
  /** Only the host knows that: within VS Code, a page out of sight is not hidden for the browser. */
  visible: boolean;
}

export const NOTHING_HEARD: Heard = { log: [], watches: [], visible: true };

export function hear(known: Heard, message: HostMessage | LogMessage): Heard {
  switch (message?.type) {
    case "log": return { ...known, log: message.entries };
    case "watches": return { ...known, watches: message.watches };
    case "controls": return message.visible === known.visible ? known : { ...known, visible: message.visible };
    default: return known;
  }
}

/** The log and the watches as the host last told them. `onShow` runs when a message of VS Code leads here. */
export function useLog(onShow: (row?: Conn) => void) {
  const [heard, setHeard] = useState(NOTHING_HEARD);
  const show = useRef(onShow);
  useEffect(() => { show.current = onShow; });
  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<HostMessage | LogMessage>) => {
      setHeard((known) => hear(known, data));
      if (data?.type === "show") show.current(data.row);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return heard;
}
