import { useEffect, useRef, useState } from "react";
import type { Change, Conn, LogMessage, WatchedPort } from "./types";

/** The log and the watches as the host last told them. `onShow` runs when a message of VS Code leads here. */
export function useLog(onShow: (row?: Conn) => void) {
  const [log, setLog] = useState<readonly Change[]>([]);
  const [watches, setWatches] = useState<readonly WatchedPort[]>([]);
  const show = useRef(onShow);
  useEffect(() => { show.current = onShow; });
  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<LogMessage>) => {
      if (data?.type === "log") setLog(data.entries);
      if (data?.type === "watches") setWatches(data.watches);
      if (data?.type === "show") show.current(data.row);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return { log, watches };
}
