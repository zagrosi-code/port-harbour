// The ports that a package.json or a Compose file names, read from its text alone.
import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./expected.mjs";

/** The ports of one script. */
async function inScript(script) {
  const { portsInPackage } = await loadModule("src/writtenPorts.ts");
  return portsInPackage(JSON.stringify({ scripts: { dev: script } }), "shop").map(({ port }) => port);
}

/** The ports of a Compose file, each with its service. */
async function inCompose(...lines) {
  const { portsInCompose } = await loadModule("src/composeFile.ts");
  return portsInCompose(lines.join("\n")).map(({ port, label }) => `${port} ${label}`);
}

test("a script names its ports in the ways of the usual tools", async () => {
  for (const [script, ...ports] of [
    ["vite --port 3000", 3000], ["vite --port=3000 --strictPort", 3000], ["vite --port '3000'", 3000], ['vite --port "3000"', 3000],
    ["next dev -p 3001", 3001], ["next dev -p3001", 3001], ["ng serve --port 4201 --open", 4201], ["storybook dev -p 6006", 6006],
    ["PORT=4000 node server.js", 4000], ["cross-env NODE_ENV=dev PORT=4000 nodemon", 4000], ["set PORT=4000&& node .", 4000],
    ["export PORT=4000; node .", 4000], ["$env:PORT=4000; node .", 4000], ["API_PORT=4000 node api", 4000],
    ["serve -l 5000", 5000], ["serve --listen 5000", 5000], ["serve -l tcp://0.0.0.0:5000", 5000], ["node . --https-port 8443", 8443],
    ["node . --serverPort=8081", 8081], ["php -S localhost:8000", 8000], ["python manage.py runserver 8000", 8000],
    ["python manage.py runserver 0.0.0.0:8000", 8000], ["python3 -m http.server 8000", 8000], ["go run . -addr :8080", 8080],
    ["go run . -addr=:8080", 8080], ["go run . -port 8080", 8080], ["java -Dserver.port=8080 -jar shop.jar", 8080], ["gunicorn app:app --bind 127.0.0.1:8000", 8000], ["wait-on http://localhost:3000/ready && cypress run", 3000],
    ["wait-on http://[::1]:3000", 3000], ["VITE_API=http://localhost:4000 vite --port 3000", 4000, 3000],
    ['concurrently "vite --port 3000" "node api --port 4000"', 3000, 4000],
    ["concurrently 'npm:web' \"sh -c 'vite --port 3000'\"", 3000], ["vite --port 3000 & vite --port 3000", 3000],
    ["docker run -p 5432:5432 postgres", 5432], ["docker run -p 127.0.0.1:5433:5432 postgres", 5433], ["docker run --publish 8080:80 web", 8080]
  ]) assert.deepEqual(await inScript(script), ports, script);
});

test("a port that hangs on a variable is known only by its default", async () => {
  for (const [script, ...ports] of [
    ["next dev -p ${PORT:-3000}", 3000], ["next dev -p ${PORT-3000}", 3000], ["next dev -p ${WEB_PORT:-${PORT:-3000}}", 3000],
    ["PORT=${PORT:-4000} node .", 4000], ["docker run -p ${DB_PORT:-5433}:5432 postgres", 5433],
    ["next dev -p $PORT"], ["next dev -p ${PORT}"], ["next dev -p ${PORT:?is not set}"], ["next dev -p ${PORT:+3000}"], ["vite --port %PORT%"],
    ["docker run -p $DB_PORT:5432 postgres"], ["next dev -p ${PORT:-$(cat port)}"], ["next dev -p `cat port`"]
  ]) assert.deepEqual(await inScript(script), ports, script);
});

test("a number that is no port of the project is left alone", async () => {
  for (const script of [
    "vite build", "jest --maxWorkers 4000", "node --inspect=9229 .", "node --inspect 9229 .", "node --inspect-port=9229 .",
    "chrome --remote-debugging-port=9222", "DEBUG_PORT=9229 node .", "mkdir -p 2026", "tsc -p 3000", "ssh -p 2222 dev@example.com",
    "ssh -L 5433:localhost:5432 example.com", "psql -h localhost -p 5432", "redis-cli -p 6379 ping", "head -l 3000",
    "node . --report 3000", "REPORT=3000 node .", "SUPPORT=3000 node .", "node . --portal 3000", "vite -p 30", "curl https://example.com:8443",
    "vite --port 0", "vite --port 70000", "vite --port 03000", "vite --port 3000.5", "vite --port 3000x", "vite --port -3000", "vite --port"
  ]) assert.deepEqual(await inScript(script), [], script);
});

test("a port of a package has the name of the package, and of the script unless that is the usual one", async () => {
  const { portsInPackage } = await loadModule("src/writtenPorts.ts");
  const scripts = { dev: "vite --port 3000", start: "vite --port 3001", storybook: "storybook dev -p 6006", "api:dev": "PORT=4000 node api" };
  const labels = (text) => portsInPackage(text, "folder").map(({ port, label }) => `${port} ${label}`);
  assert.deepEqual(labels(JSON.stringify({ name: "@shop/web", scripts })), ["3000 web", "3001 web", "6006 web storybook", "4000 web api:dev"]);
  assert.deepEqual(labels(JSON.stringify({ scripts })), ["3000 folder", "3001 folder", "6006 folder storybook", "4000 folder api:dev"]);
  assert.deepEqual(labels("\uFEFF" + JSON.stringify({ name: 5, scripts: { dev: "vite --port 3000" } })), ["3000 folder"]);
});

test("a package.json that is broken or strange names nothing", async () => {
  const { portsInPackage } = await loadModule("src/writtenPorts.ts");
  for (const text of ["", "{", "null", "[]", "5", '"vite --port 3000"', '{"scripts":null}', '{"scripts":["vite --port 3000"]}',
    '{"scripts":"vite --port 3000"}', '{"scripts":{"dev":3000}}', '{"scripts":{"dev":{"port":3000}}}', '{"config":{"port":3000}}']) {
    assert.deepEqual(portsInPackage(text, "shop"), [], text);
  }
});

test("a Compose file names the ports that it publishes, in all the usual ways", async () => {
  assert.deepEqual(await inCompose(
    "version: '3'", "x-common: &common", "  ports:", "    - 1111:1111", "services:", "  web:", "    build: .", "    ports:",
    '      - "3000:3000"  # the app', "      - 8080:80", "      - '127.0.0.1:8081:80'", '      - "[::1]:8082:80/tcp"', "", "    # a comment",
    "    expose:", "      - 4000", "  \"db\":", "    image: postgres:16", '    ports: ["5432:5432", 5433:5433]', "    environment:",
    "      PORT: 9999", "      PORTS: 9998:9998", "  mail:", "    ports:", "    - 1025:1025", "    - 8025:8025", "    restart: always",
    "volumes:", "  ports:", "    - 2222:2222"
  ), ["3000 web", "8080 web", "8081 web", "8082 web", "5432 db", "5433 db", "1025 mail", "8025 mail"]);
});

test("the long way to write a published port is read too", async () => {
  assert.deepEqual(await inCompose(
    "services:", "    web:", "        ports:", "            - target: 80", '              published: "8080"', "              mode: host",
    "            - published: 8443", "              target: 443", "              protocol: tcp", "            - target: 53",
    "              published: 5353", "              protocol: udp", "            - target: 90", "            - name: admin",
    "              published: ${ADMIN_PORT:-9000}", "              target: 9000", "            - target: 91", '              published: "9001-9005"'
  ), ["8080 web", "8443 web", "9000 web"]);
});

test("a published port that is random, unknown or not for TCP is left out, and a range counts each", async () => {
  const lines = (...ports) => ["services:", "  web:", "    ports:", ...ports.map((port) => `      - "${port}"`)];
  assert.deepEqual(await inCompose(...lines("3000", "3000-3005", "127.0.0.1::80", "53:53/udp", "$PORT:80", "${PORT}:80", "${PORT:?}:80",
    "70000:80", "0:80", "a:b", "3000:3000:3000", "")), []);
  assert.deepEqual(await inCompose(...lines("9000-9002:9000-9002", "9100-9200:9100-9200", "9300-9302:80", "9400-9390:9400-9390", "${PORT:-4000}:80",
    "${HOST:-127.0.0.1}:${PORT:-4001}:80")), ["9000 web", "9001 web", "9002 web", "4000 web", "4001 web"]);
});

test("what is no Compose file, or written in another way, names nothing and breaks nothing", async () => {
  for (const lines of [[""], ["ports:", "  - 3000:3000"], ["services:"], ["services: {web: {ports: [\"3000:3000\"]}}"], ["services:", "- web"],
    ["services:", "  web:", "    ports: *common"], ["services:", "  web: ports", "  - 3000:3000"], ["services:", "  web:", "    ports: 3000:3000"],
    ["services:", "  db:", "    ports:", "      - target: 80", "  web:", "    ports:", "      published: 3000"],
    ["services:", "  web:", "    deploy:", "      ports:", "        - 3000:3000"], ["other:", "  services:", "    web:", "      ports:", "        - 3000:3000"]]) {
    assert.deepEqual(await inCompose(...lines), [], lines.join("\n"));
  }
  assert.deepEqual(await inCompose("\uFEFFservices:\r", "  web:\r", "    ports: &web\r", "      - 3000:3000\r"), ["3000 web"]);
});

test("no text keeps the reader busy for long", async () => {
  const { portsInPackage } = await loadModule("src/writtenPorts.ts");
  const { portsInCompose } = await loadModule("src/composeFile.ts");
  const long = 256 * 1024;
  const fill = (part) => part.repeat(Math.ceil(long / part.length)).slice(0, long);
  const began = performance.now();
  for (const part of ["${", "${A:-", "${A:-${B:-3000}}", "'", "'\"`", "' \" ", "a", " ", "-p ", "--port ", "PORT=", "A_", "[::", "1:", "&", "\n", "-", "- ", "#", ",", "; "]) {
    portsInPackage(JSON.stringify({ scripts: { dev: fill(part) } }), "shop");
    portsInCompose(`services:\n  web:\n    ports:\n      - ${fill(part)}`);
    portsInCompose(`services:\n  web:\n    ports: [${fill(part)}]`);
    portsInCompose(fill(`${part}\n`));
  }
  assert.ok(performance.now() - began < 5000, `${performance.now() - began} ms`);
});
