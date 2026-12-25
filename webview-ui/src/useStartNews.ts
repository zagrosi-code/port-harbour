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
    before.current = new Map(expected.map((entry) => [keyOf(entry), entry]));
    if (words.length) setNews(words.join(". "));
  }, [expected]);
  return news;
}

const keyOf = ({ port, folder }: ExpectedPort) => berthKey(port, folder);

/** Whether a start has come one step further, or whether somebody listens after one. */
function hasNews(known: ExpectedPort, { now, start }: ExpectedPort) {
  if (start) return start.is !== known.start?.is;
  return known.start !== undefined && now !== undefined && now.is !== "missing";
}
