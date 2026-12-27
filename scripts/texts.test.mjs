// What the README and docs/ name exists, and they leave out no command and no setting.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const { commands, configuration } = JSON.parse(fs.readFileSync("package.json", "utf8")).contributes;
const files = ["README.md", ...fs.readdirSync("docs").filter((name) => name.endsWith(".md")).map((name) => `docs/${name}`)];
const read = (file) => fs.readFileSync(file, "utf8");
const found = (pattern) => [...new Set(files.flatMap((file) => read(file).match(pattern) ?? []))].sort();

test("the texts name every command by the title that VS Code shows", () => {
  const titles = commands.map(({ category, title }) => `**${category}: ${title}**`);
  assert.deepEqual(found(/\*\*Port Harbour: .+?\*\*/g), titles.sort());
});

test("the texts name every setting", () => {
  assert.deepEqual(found(/(?<=[`"])harbour\.\w+/g), Object.keys(configuration.properties).sort());
});

test("every link inside the repository leads somewhere", () => {
  for (const file of files) {
    for (const [, linked, source] of read(file).matchAll(/\]\((?!https:)(.+?)\)|<img[^>]+src="(?!https:)(.+?)"/g)) {
      const target = linked ?? source;
      const [name, heading] = target.split("#");
      const to = name ? path.join(path.dirname(file), name) : file;
      assert.ok(fs.existsSync(to), `${file} leads to ${target}`);
      if (heading !== undefined) assert.ok(headings(read(to)).includes(heading), `${file} leads to ${target}`);
    }
  }
});

/** The headings of a text as GitHub names them in links. */
function headings(text) {
  return [...text.matchAll(/^#+ (.+)$/gm)].map(([, title]) => title.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-"));
}
