// Scenes that together reach every branch of the drawing code, and a record of every call that
// the harbour makes on its canvases for them.
import test from "node:test";
import { sail } from "./scene-fleet.mjs";
import { fingerprint, listener, openHarbour } from "./scene-harness.mjs";

const at = (month, day, hour, minute = 34, second = 0) => new Date(2026, month - 1, day, hour, minute, second);
const hours = { dawn: at(6, 16, 5), day: at(6, 16, 12), goldenHour: at(6, 16, 17), dusk: at(6, 16, 19), night: at(6, 16, 22) };

const forward = (kind, clients) => ({ forward: { kind, target_port: 80 }, clients });
// The busiest process gets the cathedral. The others bring every kind of vessel.
const town = [
  listener(3000, "node", { clients: 2, framework: "Next.js" }), listener(3001, "node", { clients: 1 }), listener(3002, "node"),
  listener(9000, "ssh", forward("ssh", 2)), listener(8001, "kubectl", forward("kubectl", 0)),
  listener(5432, "postgres", { clients: 4, framework: "PostgreSQL" }),
  listener(5433, "postgres", { clients: 0, container_engine: "docker" }),
  listener(80, "nginx", { clients: 12, framework: "nginx" }), listener(52000, "rapportd"),
  listener(8080, "java", { clients: 0, framework: "Spring Boot" }),
  listener(6379, "redis-server", { clients: 1 }), listener(4000, "my_app"), listener(27017, "mongod")
];
const village = [listener(631, "cupsd"), listener(3000, "node", { clients: 0 }), listener(5432, "postgres", { clients: 3 })];

/** Draws each scene once, in a harbour of its own, then points at all of it to record what is where. */
export function record(t, part, scenes, page) {
  const recording = {};
  for (const [name, { date = hours.day, now = 0, conns = town, streets = 0, size = [640, 360], stoppedContainers = [], ...given }] of Object.entries(scenes)) {
    const { scene, clock, createCanvas, takeCalls } = openHarbour(page);
    const canvas = createCanvas();
    Object.assign(clock, { date, now });
    scene.setHarbourSize(...size);
    const state = {
      buildings: scene.buildSkyline(conns, "mediterranean").map((b, i) => ({ ...b, x: b.x + i * streets })),
      listenConns: conns, expected: [], published: new Map(), clients: new Map(conns.map((c) => [c, c.clients]).filter(([, n]) => n !== undefined)),
      frame: 0, sky: scene.getSmoothSky(false, given.weather ?? "clear"), tod: scene.getTimeOfDay(), theme: "mediterranean", weather: "clear",
      heatMap: false, networkGraph: false, crtMode: false, musicOn: false, jukeboxSeen: true,
      runningContainers: [], images: [], tickerEvents: [], selectedKey: null, dimsOthers: false, still: false,
      ...given
    };
    const { buildings, runningContainers, sky, tod, theme, still } = state;
    const layers = scene.createStillLayers()(buildings, runningContainers, stoppedContainers, sky, tod, theme, still);
    const ships = scene.drawScene(canvas.getContext("2d"), { ...state, ...layers });

    const targets = [];
    for (let y = scene.SKY_TOP; y < scene.PIXEL_H; y += 3) {
      for (let x = 0; x < scene.PIXEL_W; x += 3) {
        const target = JSON.stringify(part === "vessels"
          ? { ship: scene.hitAt(ships, x, y).shipHit?.key } : { ...scene.hitAt([], x, y).scenic });
        if (target !== targets.at(-1)?.target) targets.push({ x, y, target });
      }
    }
    recording[name] = {
      drawn: fingerprint(`${t.name}, ${name}`, takeCalls(part)),
      targets: fingerprint(`${t.name}, ${name}, targets`, targets.map(({ x, y, target }) => `${x},${y} ${target}`))
    };
  }
  t.assert.snapshot(recording);
}

/** Opens the whole view and records what is drawn between the moments of a story. */
async function tell(t, part, props, story) {
  const harbour = openHarbour({ keepsCalls: true });
  const view = await harbour.visit(props);
  const recording = {};
  await story({
    ...harbour, ...view,
    moment(name) { recording[name] = fingerprint(`${t.name}, ${name}`, harbour.takeCalls(part)); }
  });
  t.assert.snapshot(recording);
}

/** Tests that every scene is drawn as before, as far as this part is concerned: "scenery" or "vessels". */
export function recordScenes(part) {
  test("as time goes by", (t) => {
    const scenes = {};
    for (const frame of [0, 6, 30, 70, 110, 150, 240, 380, 640, 730, 1000, 1830, 3000, 3650, 5000, 8500, 9500, 18_010]) {
      scenes[`night, frame ${frame}`] = { date: hours.night, frame };
    }
    for (const frame of [0, 30, 200, 1000]) {
      scenes[`golden hour, frame ${frame}`] = { date: hours.goldenHour, frame };
      scenes[`dusk, frame ${frame}`] = { date: hours.dusk, frame };
    }
    record(t, part, { ...scenes, "a long time in the rain": { weather: "rain", frame: 1200 } });
  });

  test("the calendar", (t) => {
    record(t, part, {
      "a day the parrot visits": { date: at(6, 15, 12) },
      "the 13th": { date: at(6, 13, 12) },
      "the 13th without a cathedral": { date: at(6, 13, 12), conns: village },
      "3 AM": { date: at(6, 16, 3) },
      "3 AM, a little later": { date: at(6, 16, 3), frame: 4 },
      "Halloween": { date: at(10, 31, 12), frame: 100 },
      "December": { date: at(12, 8, 12) },
      "December, a reindeer passing": { date: at(12, 8, 12), frame: 100 },
      "December, the reindeer gone": { date: at(12, 8, 12), frame: 1175 },
      "New Year's Eve at eight": { date: at(12, 31, 20) },
      "New Year's Eve at nine": { date: at(12, 31, 21), frame: 30 },
      "New Year's Day at half past midnight": { date: at(1, 1, 0) },
      "New Year's Day at half past one": { date: at(1, 1, 1) }
    });
  });

  test("streets wide enough for a bridge", (t) => {
    const scenes = {
      "at golden hour": { date: hours.goldenHour, streets: 12 },
      "at dusk": { date: hours.dusk, streets: 12, frame: 30 },
      "with someone crossing": { streets: 12, now: 800 }
    };
    for (let day = 14; day <= 20; day++) scenes[`June ${day}`] = { date: at(6, day, 12), streets: 12 };
    record(t, part, scenes);
  });

  test("towns of every size", (t) => {
    record(t, part, {
      "nobody": { conns: [] },
      "one listener": { conns: [listener(22, "")] },
      "one busy process": { conns: Array.from({ length: 6 }, (_, i) => listener(3000 + i, "node", { clients: i })), date: hours.dusk },
      "a village": { conns: village },
      "a village at night": { conns: village, date: hours.night },
      "a metropolis": { conns: Array.from({ length: 26 }, (_, i) => listener(2000 + i * 7, `service-${i % 21}`, { clients: i % 4 })) }
    });
  });

  test("vessels", (t) => {
    const { scene: { connKey } } = openHarbour();
    const scenes = {};
    for (const conn of town) scenes[`${conn.port} selected`] = { selectedKey: connKey(conn), dimsOthers: true, frame: 200 };
    const forwards = ["ssh", "socks", "kubectl", "marked", "ssh", "socks", "kubectl"]
      .map((kind, i) => listener(9000 + i, "ssh", forward(kind, [3, 0, undefined][i % 3])));
    const crowd = Array.from({ length: 95 }, (_, i) => listener(2000 + i, `service-${i % 21}`));
    const expected = [
      { port: 2005, label: "Taken", now: { is: "taken", by: { program: "node" }, row: crowd[5] } },
      { port: 5432, label: "Taken too", now: { is: "taken", by: { program: "PostgreSQL" }, row: town[5] } },
      { port: 7000, label: "Web app", now: { is: "missing" } }, { port: 7001, label: "", now: { is: "missing" } }
    ];
    const starts = ["coming", "silent", "ended"].map((is, i) => (
      { port: 7000 + i, label: "Web app", now: { is: "missing" }, starter: "npm: dev", start: { is, by: "npm: dev", code: 1 } }
    ));
    const load = (i) => ({ memory_bytes: i * 2e8, cpu_percent: i * 12, processes: 1 });
    record(t, part, {
      ...scenes,
      "more forwards than berths": { conns: forwards, date: hours.night },
      "a forward beyond the last berth": { conns: forwards, selectedKey: connKey(forwards[6]) },
      "a selection that has gone": { selectedKey: "gone", dimsOthers: true },
      "a spotlight without a selection": { dimsOthers: true },
      "expected ports": { expected, frame: 200, networkGraph: true },
      "expected ports at night": { expected, date: hours.night, selectedKey: "expected:7000", dimsOthers: true },
      "expected ports in a crowd": { expected, conns: crowd },
      "servers on their way": { expected: starts, frame: 200 },
      "servers on their way at night": { expected: starts, date: hours.night, frame: 200 },
      "servers on their way to a crowd": { expected: starts, conns: crowd },
      "servers with a load": { conns: town.map((conn, i) => ({ ...conn, load: load(i) })), frame: 30 },
      "the ports of containers": { published: new Map(town.slice(-2).map((conn) => [conn, "web"])) },
      "servers that nobody has used for long": { conns: town.map((conn, i) => ({ ...conn, clients: 0, leftover: i % 2 > 0 })), date: hours.night }
    });
  });

  test("windows of every size", (t) => {
    record(t, part, {
      "a side bar in the rain": { size: [170, 868], weather: "rain", frame: 40 },
      "a side bar at night": { size: [300, 720], date: hours.night, frame: 200 },
      "a high window in December": { size: [440, 700], date: at(12, 8, 12), frame: 100 },
      "a wide window in a storm": { size: [1280, 360], weather: "storm", frame: 100 },
      "the widest window at dusk": { size: [1280, 604], date: hours.dusk, frame: 1000 }
    });
  });

  test("with reduced motion", (t) => {
    record(t, part, { "a cruising yacht": { frame: 1000 } }, { reducedMotion: true });
  });

  test("Docker", (t) => {
    const container = (i, ports = []) => ({ id: `c${i}`, name: i ? `web-${i}` : "", image: "nginx:1", status: "Up 2 hours", ports });
    const containers = (count) => Array.from({ length: count }, (_, i) => container(i));
    const port = (host_port, container_port) => ({ host_ip: "", host_port, container_port, proto: "tcp" });
    const image = (mb, i) => ({ id: `i${i}`, size_bytes: mb * 1024 * 1024 });
    const event = (action, extra) => ({ action, id: "0123456789abcdef", ...extra });
    record(t, part, {
      "two containers": { runningContainers: [container(0, [port(8080, 80), port(null, 443), port(1, 2)]), container(1)] },
      "a full palazzo": { runningContainers: containers(25), stoppedContainers: containers(12), frame: 40 },
      "small images": { images: [0, 10, 100].map(image), frame: 300 },
      "large images": { images: [500, 2000, 1, 1, 1].map(image), frame: 300 },
      "events": { tickerEvents: [event("start", { name: "web" }), event("pull", { image: "nginx:1" }), event("die")], now: 12_345 },
      "more events than fit": { tickerEvents: Array.from({ length: 14 }, (_, i) => event("start", { name: `web-${i}` })) }
    });
  });

  test("overlays", (t) => {
    record(t, part, {
      "heat map": { heatMap: true, frame: 20 },
      "network graph": { networkGraph: true, frame: 20 },
      "network graph of a village": { networkGraph: true, conns: village },
      "CRT": { crtMode: true },
      "music": { musicOn: true, frame: 7 },
      "a jukebox nobody has tried": { jukeboxSeen: false },
      "the jukebox still waiting": { jukeboxSeen: false, frame: 20 },
      "music on a jukebox nobody has tried": { jukeboxSeen: false, musicOn: true }
    });
  });

  test("every hour, theme and weather", async (t) => {
    await tell(t, part, { snapshot: { conns: town } }, async ({ scene, clock, update, frame, moment }) => {
      const themes = ["mediterranean", "tokyo", "caribbean", "scandinavian"];
      const weathers = ["storm", "rain", "fog", "clear"];
      for (const [i, [hour, date]] of Object.entries(hours).entries()) {
        for (const [j, theme] of themes.entries()) {
          const weather = weathers[(i + j) % 4];
          clock.date = date;
          await update({ sceneSettings: { ...scene.defaultSceneSettings(), theme, weather } });
          frame();
          moment(`${hour}, ${theme}, ${weather}`);
        }
      }
      // The sky blends into the next one during the last hour before it.
      for (const hour of [4, 6, 16, 18, 20]) {
        clock.date = at(6, 16, hour, 45);
        frame();
        moment(`${hour}:45`);
      }
    });
  });

  test("the still layers are painted again only when they change", async (t) => {
    await tell(t, part, {}, async ({ clock, update, frame, moment }) => {
      clock.date = at(6, 16, 12, 0, 10);
      frame();
      moment("an empty harbour");
      await update({ snapshot: { conns: town } });
      frame();
      moment("a town at the stroke of noon");
      await update({ snapshot: { conns: town.map((conn) => ({ ...conn, clients: 5 })) } });
      frame();
      moment("the same buildings with more clients");
      await update({ snapshot: { conns: village } });
      frame(600);
      moment("a village");
      const street = Array.from({ length: 18 }, (_, i) =>
        Array.from({ length: i < 12 ? 8 : 1 }, (_, j) => listener(3000 + i * 100 + j, `service-${i}`)));
      await update({ snapshot: { conns: street.flat() } });
      frame();
      moment("small houses squeezed between large ones");
    });
  });

  test("tooltips", async (t) => {
    const vessels = {
      "a server": listener(3000, "node", { clients: 2, framework: "Next.js", project: "shop" }),
      "a server in a long folder": listener(3000, "node", { clients: 0, framework: "Next.js", project: "p".repeat(60) }),
      "a known port": listener(5432, "postgres", { service: "postgresql", ipv6: true, pid: null }),
      "a forward": listener(9000, "ssh", forward("ssh", 1)),
      "a forward without a target": listener(9000, "ssh", { forward: { kind: "marked" } }),
      "a datagram socket": listener(5353, "mdns", { proto: "UDP" })
    };
    await tell(t, part, {}, async ({ scene, canvas, createCanvas, update, move, leave, frame, find, moment }) => {
      for (const [name, conn] of Object.entries(vessels)) {
        await update({ snapshot: { conns: [conn] } });
        const [{ x, y, w, h }] = sail(openHarbour().scene, [conn]).hits;
        await move(x + w / 2, y + h - 6);
        frame();
        moment(name);
      }
      for (const key of ["bldg:mdns", "lighthouse", "whale"]) {
        await move(...find(key));
        frame();
        moment(key.replace(":", " "));
      }
      await leave();
      frame();
      moment("nothing");

      const ctx = canvas.getContext("2d");
      for (const [name, x, y] of [["in the open", 300, 200], ["at the right edge", 630, 200], ["at the top", 300, 10]]) {
        scene.drawTooltip(ctx, x, y, scene.berthLines({ port: 3000, expected: [], conn: vessels["a server"] }));
        scene.drawScenicTooltip(ctx, x, y, { lines: ["a line", "a longer line"] });
        moment(name);
      }
    });
  });

  test("the harbour master's story", async (t) => {
    const crowd = Array.from({ length: 19 }, (_, i) => listener(2000 + i, `service-${i % 18}`));
    const alone = [listener(3000, "node"), listener(3001, "node")];
    for (const [place, conns] of Object.entries({ "a small town": [...village, listener(3001, "node")], "a crowded town": crowd, "a town of one": alone })) {
      await t.test(place, async (t) => {
        await tell(t, part, { snapshot: { conns } }, async ({ frame, find, click, moment }) => {
          frame();
          moment("at his post");
          await click(...find("princess"));
          for (let seconds = 1; seconds < 20; seconds++) {
            for (let i = 0; i < 5; i++) frame(200);
            moment(`after ${seconds} seconds`);
            // One errand at a time.
            if (seconds === 4) await click(...find("princess"));
          }
        });
      });
    }
  });

  test("Docker events", async (t) => {
    await tell(t, part, { snapshot: { conns: village } }, async ({ update, frame, moment }) => {
      const states = ["running", "exited", "running", "paused"];
      await update({ docker: {
        containers: states.map((state, i) => ({ id: `c${i}`, name: `web-${i}`, image: "nginx:1", state, status: state, ports: [] })),
        images: Array.from({ length: 14 }, (_, i) => ({ id: `i${i}`, size_bytes: 1 }))
      } });
      frame();
      moment("containers and images");

      const events = {
        "a container starts": { action: "start", id: "c1" },
        "a container is created": { action: "create", image: "registry.example/a/very/long/image/name:latest", id: "" },
        "a container dies": { action: "die", id: "c1" },
        "a container stops": { action: "stop", name: "web", image: "nginx:1", id: "" },
        "a container is killed": { action: "kill", name: "web", id: "c1" },
        "a container is paused": { action: "pause", name: "web", id: "c1" },
        "an image is pulled": { action: "pull", name: "nginx", id: "nginx" },
        "something else": { action: "exec_start", name: "web", id: "c1" }
      };
      for (const [name, event] of Object.entries(events)) {
        await update({ recentEvents: [event] });
        // The notice lasts 2.4 seconds and the crossing 5.5.
        for (const ms of [100, 800, 1000, 400, 1400, 1700, 200]) frame(ms);
        moment(name);
      }
      await update({ recentEvents: [events["a container starts"]] });
      frame();
      await update({ recentEvents: [events["a container dies"], events["a container starts"]] });
      frame();
      moment("one leaves while another arrives");
    });
  });

  test("port history", async (t) => {
    await tell(t, part, {}, async ({ scene, update, frame, moment }) => {
      const [busy, quiet] = [listener(3000, "node", { clients: 1 }), listener(5432, "postgres", { clients: 0 })];
      await update({ snapshot: { conns: [busy, quiet] } });
      frame();
      moment("one sample");
      for (let i = 0; i < 34; i++) await update({ snapshot: { conns: [{ ...busy, clients: i % 7 }, quiet] } });
      frame();
      moment("more samples than are kept");
      await update({ selectedKey: scene.connKey(busy) });
      frame();
      moment("selected");
      await update({ snapshot: { conns: [quiet] } });
      await update({ snapshot: { conns: [busy, quiet] } });
      frame();
      moment("back after closing");
    });
  });

  test("new processes", async (t) => {
    await tell(t, part, { snapshot: { conns: village } }, async ({ update, frame, moment }) => {
      frame();
      moment("nothing is new at first");
      await update({ snapshot: { conns: [...village, listener(8080, "java"), listener(6379, "redis-server")] } });
      for (const ms of [100, 3000, 3900, 700]) {
        frame(ms);
        moment(`cranes after another ${ms} ms`);
      }
      await update({ snapshot: { conns: [...village, listener(6379, "redis-server")] } });
      frame(100);
      moment("one process gone again");
      frame(400);
      moment("the cranes gone");
    });
  });

  test("the CRT code", async (t) => {
    await tell(t, part, {}, async ({ type, frame, moment }) => {
      const code = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
      type("ArrowUp", ...code.slice(0, 9), "x");
      frame();
      moment("a mistake");
      type("ArrowUp", ...code);
      frame();
      moment("on");
      type(...code);
      frame();
      moment("off");
    });
  });
}
