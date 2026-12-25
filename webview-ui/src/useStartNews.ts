import { useEffect, useRef, useState } from "react";
import { presenceLabel, type ExpectedPort } from "../../src/expected";
import { berthKey } from "./types";

/** What has become of the starts since the host told of them last, in words for whoever cannot see it. */
export function useStartNews(expected: readonly ExpectedPort[]) {
  const [news, setNews] = useState("");
  const before = useRef<ReadonlyMap<string, ExpectedPort>>(new Map());
  useEffect(() => {
    const words = expected.flatMap((entry) => {
      const known = before.current.get(keyOf(entry));
      return known && hasNews(known, entry) ? [`Port ${entry.port}${entry.folder ? ` of ${entry.folder}` : ""}: ${presenceLabel(entry)}`] : [];
    });
    before.current = new Map(expected.flatMap((entry) => {
      // While nobody can tell, the last word on a port stands.
      const last = entry.now ? entry : before.current.get(keyOf(entry));
      return last ? [[keyOf(entry), last]] : [];
    }));
    if (words.length) setNews(words.join(". "));
  }, [expected]);
  return news;
}

const keyOf = ({ port, folder }: ExpectedPort) => berthKey(port, folder);

/** Whether a start has come one step further, or is over, with a server or without. */
function hasNews(known: ExpectedPort, { now, start }: ExpectedPort) {
  return now !== undefined && start?.is !== known.start?.is;
}
