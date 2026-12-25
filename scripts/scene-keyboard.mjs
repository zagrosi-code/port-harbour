// Somebody who explores the harbour without a mouse.
import assert from "node:assert/strict";
import { sail } from "./scene-fleet.mjs";
import { openHarbour } from "./scene-harness.mjs";

export const TS = Date.UTC(2026, 5, 16, 10);
export const label = (element) => element.getAttribute("aria-label");

/** Opens a harbour and draws it once, so that there is something to reach. */
export async function open(conns, { ts = TS, ...given } = {}) {
  const harbour = openHarbour();
  const { document, withRole } = harbour;
  const view = await harbour.visit({ snapshot: { ts, conns }, ...given });
  const draw = async (times = 1) => {
    let picture;
    for (let i = 0; i < times; i++) picture = view.frame();
    await view.settle();
    return picture;
  };
  const options = () => withRole("option");
  const named = (words) => {
    const option = options().find((option) => label(option).includes(words));
    assert.ok(option, `${words} can be reached`);
    return option;
  };
  await draw();
  return {
    ...harbour, ...view, draw, options, named,
    /** The words of what has the keyboard, or nothing if that has gone. */
    here: () => label(document.activeElement),
    /** As the Tab key does. */
    async enter() {
      options().find((option) => option.getAttribute("tabindex") === "0").focus();
      await view.settle();
    },
    /** As a screen reader does. */
    async goTo(words) {
      named(words).focus();
      await view.settle();
    },
    async scan(conns, seconds = 1) {
      await view.update({ snapshot: { ts: ts + seconds * 1000, conns } });
      await draw();
    }
  };
}

/** The lines of the tooltip in a picture, which is what is drawn last. */
export function tooltip(picture) {
  const last = picture.slice(picture.lastIndexOf(".scale("));
  return [...last.matchAll(/fillText\((.*),[-\d.]+,[-\d.]+\)/g)].map(([, line]) => line);
}

/** The ports of the vessels as someone reads them: row by row from the quay, and from left to right. */
export function inOrder(scene, conns) {
  return rows(scene, conns).flat().map(({ conn }) => conn.port);
}

export function rows(scene, conns) {
  const byRow = Map.groupBy(sail(scene, conns).hits, ({ home }) => home.y);
  return [...byRow].sort(([one], [other]) => one - other).map(([, hits]) => hits.sort((a, b) => a.home.x - b.home.x));
}

export const portOf = (words) => Number(/^port (\d+)/.exec(words)?.[1]);

export const container = { id: "c1", name: "web", image: "nginx:1", state: "running", status: "Up 2 hours", ports: [] };
export const withDocker = { docker: { containers: [container, { ...container, id: "c2", name: "db" }], images: [] } };
