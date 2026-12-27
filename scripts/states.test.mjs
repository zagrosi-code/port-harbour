// The six states of a port: which one it is, and that each has a sign and a word of its own.
import assert from "node:assert/strict";
import test from "node:test";
import { listener } from "./scene-harness.mjs";
import { followed } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const {
  LAMPS, LATE, LIGHTS, SIGNS, SMALL_LAMPS, STATE_WORDS, activityOf, expectedState, isLate, isUncounted, stateOf
} = loadWebview('export * from "./signs"; export * from "./state";');

const STATES = ["taken", "missing", "starting", "connected", "idle", "leftover"];
const words = (given) => STATES.map((state) => given[state]?.trim().toLowerCase());

/** Fails if one of the states has none of these, or shares it with another. */
function assertOwn(given, what) {
  given.forEach((one, i) => assert.ok(one, `${what} of ${STATES[i]}`));
  assert.equal(new Set(given).size, STATES.length, `${what}: ${given.join(" | ")}`);
}

test("each state has a word of its own, and so has a start that is late", () => {
  assert.deepEqual(Object.keys(STATE_WORDS).sort(), [...STATES].sort());
  assertOwn(words(STATE_WORDS), "word");
  assertOwn(words(LIGHTS), "light in words");
  assert.ok(!words(STATE_WORDS).includes(LATE.toLowerCase()));
});

test("each state has a sign of its own, whose shape alone tells it from the others", () => {
  for (const [what, signs, size] of [["lamp", LAMPS, 9], ["lamp in a crowd", SMALL_LAMPS, 5], ["sign", SIGNS, 11]]) {
    assert.deepEqual(Object.keys(signs).sort(), [...STATES].sort());
    // In high contrast there is one colour for whatever is lit. The rest is the ground, or lets it through.
    const shapes = STATES.map((state) => {
      const { rows, inks } = signs[state];
      assert.deepEqual(rows.map((row) => row.length), Array(size).fill(size), `${what} of ${state}`);
      return rows.map((row) => row.replace(/[^.]/g, (letter) => {
        const color = followed[/^var\((--[\w-]+)\)$/.exec(inks[letter])?.[1]] ?? inks[letter];
        assert.ok(color, `${what} of ${state} has a colour for ${letter}`);
        return /background|transparent/.test(color) ? "." : "#";
      })).join("\n");
    });
    assertOwn(shapes, what);
  }
});

const taken = { is: "taken" }, missing = { is: "missing" };

test("the state of a listener: taken before all else, then its clients, then whether somebody left it over", () => {
  const cases = [
    [{ clients: 2 }, [{ now: taken }], "taken"], [{ clients: 2 }, [{ now: missing }, { now: taken }], "taken"],
    [{ clients: 2 }, [{ now: { is: "up" } }], "connected"], [{ clients: 1, leftover: true }, [], "connected"],
    [{ clients: 0, leftover: true }, [], "leftover"], [{ clients: 0 }, [{}], "idle"], [{}, undefined, "idle"]
  ];
  for (const [extra, expected, state] of cases) assert.equal(stateOf(listener(3000, "node", extra), expected), state, JSON.stringify([extra, expected]));
});

test("a list says how many clients there are, and does not call idle what nobody can count", () => {
  const said = (extra) => {
    const conn = listener(5000, "node", extra), state = stateOf(conn);
    return [isUncounted(conn, state), activityOf(conn, state)];
  };
  assert.deepEqual(said({ clients: 1 }), [false, "1 client"]);
  assert.deepEqual(said({ clients: 3 }), [false, "3 clients"]);
  assert.deepEqual(said({ clients: 0 }), [false, undefined]);
  // From an older scanner, and one that speaks UDP
  assert.deepEqual(said({}), [true, "Unknown"]);
  assert.deepEqual(said({ proto: "UDP", state: "" }), [true, ""]);
});

test("the state of a port that a project expects, and a start that calls again after a minute", () => {
  const cases = [
    [{}, undefined], [{ now: missing }, "missing"], [{ now: missing, start: { is: "ended", by: "db" } }, "missing"],
    [{ now: missing, start: { is: "coming" } }, "starting"], [{ now: missing, start: { is: "silent" } }, "missing"],
    [{ now: taken }, "taken"], [{ now: { is: "up" } }, "idle"], [{ now: { is: "unclear" } }, undefined]
  ];
  for (const [entry, state] of cases) assert.equal(expectedState(entry), state, JSON.stringify(entry));
  assert.deepEqual(cases.filter(([entry]) => isLate(entry)).map(([{ start }]) => start.is), ["silent"]);
});
