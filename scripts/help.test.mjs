// The help shows what it explains: every lamp beside its word, and every vessel and every berth as the harbour draws them.
import assert from "node:assert/strict";
import test from "node:test";
import { openPage, textOf } from "./page.mjs";
import { SAMPLES } from "./scene-fleet.mjs";
import { onPaper } from "./scene-paper.mjs";
import { styles } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const {
  AT_WORK, BERTHS, FLEET, HelpDialog, LIGHTS, Pixels, SIGNS, SIGN_SCALE, STATE_WORDS, WORDS, createElement, renderToStaticMarkup, text, vesselKind
} = loadWebview(`
  export * from "./exhibits";
  export { HelpDialog } from "./HelpDialog";
  export { vesselKind } from "./harbor/fleet";
  export { WORDS } from "./harbor/words";
  export { SIGN_SCALE } from "./inspector/StateRow";
  export { Pixels } from "./pixels";
  export { LIGHTS, SIGNS, STATE_WORDS } from "./signs";
`);
const help = createElement(HelpDialog, { onClose() {} });

/** The pictures in the help of a page, each with the paper that it is painted on */
async function openPictures(t) {
  const page = await openPage(t, { hasSeenTutorial: true });
  const papers = onPaper(page.document);
  await page.press("Show help");
  const [dialog] = page.all("dialog");
  return page.all("canvas").filter((canvas) => dialog.contains(canvas)).map((canvas) => ({ canvas, paper: papers.get(canvas) }));
}

test("the help shows the lamp of every state beside its word, and says how it shines", () => {
  const [, list] = renderToStaticMarkup(help).match(/<ul class="lamps">(.*?)<\/ul>/);
  const entries = list.split("</li>").slice(0, -1);
  assert.equal(entries.length, Object.keys(STATE_WORDS).length);
  for (const [state, word] of Object.entries(STATE_WORDS)) {
    const [entry, ...others] = entries.filter((one) => one.includes(`<strong>${word}</strong>: `));
    assert.deepEqual(others, []);
    assert.ok(entry.includes(renderToStaticMarkup(createElement(Pixels, { picture: SIGNS[state], scale: SIGN_SCALE }))), state);
    assert.ok(entry.includes(`<small>${LIGHTS[state]}</small>`), state);
  }
});

test("the help shows a vessel of every kind", () => {
  assert.deepEqual(Object.keys(FLEET).sort(), Object.keys(SAMPLES).sort());
  const words = text(help);
  for (const [kind, [name, meaning, { conn }]] of Object.entries(FLEET)) {
    assert.equal(vesselKind(conn), kind);
    assert.ok(words.includes(`${name} ${meaning}`), kind);
  }
});

test("a vessel has a port in the help that its kind usually has, and shares it with no other kind", () => {
  const ports = Object.values(FLEET).map(([, , { port }]) => port);
  assert.equal(new Set(ports).size, ports.length);
  const [, meaning, { port, conn }] = FLEET.database;
  assert.equal(port, 5432);
  assert.ok(meaning.includes(conn.framework), "the first example is the one in the picture");
});

test("all that the help tells of has a picture that can be read, though nobody has to look at it", async (t) => {
  const pictures = await openPictures(t);
  const exhibits = [...Object.values(FLEET), AT_WORK, ...Object.values(BERTHS)];
  assert.deepEqual(pictures.map(({ canvas: { parentNode: { parentNode: { children: [, name] } } } }) => textOf(name)), exhibits.map(([name]) => name));
  for (const [i, [name, , { port }]] of exhibits.entries()) {
    const { canvas, paper } = pictures[i];
    assert.equal(canvas.getAttribute("aria-hidden"), "true", name);
    const read = (words) => paper.read(words, { x: 0, y: 0, w: 88, h: 64 });
    assert.ok(read(port), `${name}: ${port}`);
    const [word] = Object.entries(BERTHS).find(([, [other]]) => other === name) ?? [];
    if (word) assert.ok(read(WORDS[word].word), `${name}: ${word}`);
  }
  assert.deepEqual(Object.keys(BERTHS).sort(), Object.keys(WORDS).sort(), "every word that a plate can say");
});

test("the narrowest side bar cuts no lamp off a picture in the help", async (t) => {
  const css = styles("help.css");
  const numbers = (pattern) => css.match(pattern).slice(1).map(Number);
  const [around, border] = numbers(/#harbour-help \{ width: min\(800px, calc\(100% - (\d+)px\)\);[^}]* border: (\d+)px/);
  const [padding] = numbers(/@media \(max-width: 520px\) \{\s+#harbour-help \{ padding-inline: (\d+)px; \}/);
  const [narrow, reach] = numbers(/@media \(max-width: (\d+)px\) \{\s+#harbour-help \.portrait \{ margin-inline: -(\d+)px; \}/);
  const room = (width) => width - around - 2 * border - 2 * padding;
  assert.equal(room(narrow), 2 * 88, "a picture that has room beside others stays as wide as they are");
  assert.ok(reach <= padding, "nothing is wider than the page");
  const cut = (88 - (room(170) + 2 * reach) / 2) / 2;
  for (const { canvas, paper } of await openPictures(t)) {
    const plate = [...paper.pixels].filter(([, color]) => color === "#0a101c").map(([spot]) => spot % 1000);
    assert.ok(Math.min(...plate) >= cut, `${textOf(canvas.parentNode.parentNode)}: ${Math.min(...plate)} < ${cut}`);
  }
});

test("the help says what depth, smoke and a late start mean", () => {
  const words = text(help);
  assert.match(words, /lies deep holds much in memory/);
  assert.match(words, /smokes a lot keeps the processor busy/);
  assert.match(words, /LATE Its server was started more than a minute ago, and still nothing listens/);
  assert.match(words, /lighthouse shines on what is taken, missing or late/);
  assert.match(words, /nobody can tell whose server has it, the lamp stays dark until somebody connects/);
});

test("the help calls every button by the name that stands on it", () => {
  const words = text(help);
  for (const name of ["Start missing…", "Tidy up…", "Mark as forward", "Watch port", "Copy free port", "Stop process", "Mute", "Close", "Pause world"]) {
    assert.ok(words.includes(name), name);
  }
});
