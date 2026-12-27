import { useEffect, useState } from "react";
import { actionTone } from "./inspector/tones";
import type { DockerEvent } from "./types";

const SHOWN_MS = 2400;

/** Says for a moment what Docker has just done. Its tab and the edge of the water keep the latest of it. */
export function DockerNews({ events: [latest] }: { events: readonly DockerEvent[] }) {
  const [read, setRead] = useState<DockerEvent>();
  useEffect(() => {
    if (!latest) return;
    const timer = setTimeout(() => setRead(latest), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [latest]);
  return latest && latest !== read && (
    <p className="docker-news">
      <span className={actionTone(latest.action)}>{latest.action}</span> {latest.name || latest.image || latest.id}
    </p>
  );
}
