import { isUp } from "../../src/docker";
import { countPresent, type ExpectedPort } from "../../src/expected";
import { isListener } from "../../src/listeners";
import { counted } from "../../src/text";
import { Pixels } from "./pixels";
import { SIGNS, STATE_WORDS } from "./signs";
import { CALLS, expectedState, type PortState } from "./state";
import type { DockerSnapshot, Snapshot } from "./types";

/** One of the things that the harbour has to say as a whole. Those that need somebody have the sign of their state. */
interface Count {
  text: string;
  state?: PortState;
}

/** What needs somebody comes first, and then who is on the way. If all that the projects expect is there, that is the news. */
function countsOf(snapshot: Snapshot | null, docker: DockerSnapshot | null, expected: readonly ExpectedPort[]): Count[] {
  const states = expected.map(expectedState);
  const calls = [...CALLS, "starting" as const].flatMap((state) => {
    const count = states.filter((one) => one === state).length;
    return count ? [{ state, text: `${count} ${STATE_WORDS[state].toLowerCase()}` }] : [];
  });
  const isWell = expected.length > 0 && countPresent(expected) === expected.length;
  const containers = docker?.containers ?? [];
  const running = containers.filter(isUp).length;
  return [
    ...calls,
    ...(isWell ? [{ state: "connected" as const, text: `${expected.length} of ${expected.length} expected are up` }] : []),
    { text: counted(snapshot?.conns.filter(isListener).length ?? 0, "port") },
    ...(containers.length ? [{ text: `${running < containers.length ? `${running} of ` : ""}${counted(containers.length, "container")}` }] : [])
  ];
}

/** Stands at the head of the list, or in the corner of the picture while the list is closed. */
export function Tally({ snapshot, docker, expected }: {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  expected: readonly ExpectedPort[];
}) {
  return (
    <p className="tally">
      {countsOf(snapshot, docker, expected).map(({ text, state }, i) => (
        <span key={text} className={state || !i ? "answer" : undefined}>{state && <Pixels picture={SIGNS[state]} />}{text}</span>
      ))}
    </p>
  );
}
