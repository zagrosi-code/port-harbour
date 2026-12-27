import type { ExpectedPort } from "../../src/expected";
import type { VesselKind } from "./harbor/fleet";
import type { Sitter } from "./harbor/portrait";
import { type Word, WORDS } from "./harbor/words";
import type { PortState } from "./state";
import type { Conn } from "./types";

// What the help shows: every lamp, every vessel, and every word that a berth can have. The types leave none of them out.

/** What each lamp says */
export const STATES: Record<PortState, string> = {
  connected: "it has clients, and draws a wake",
  idle: "it listens, and nobody is there",
  taken: "a project expects the port, and somebody else has it",
  missing: "a project expects the port, and nothing listens there",
  starting: "a server for the port is on its way",
  leftover: "it has no clients, and its project is not open in any window that Port Harbour knows of"
};

/** A picture with what it is called and what it stands for */
export type Exhibit = [name: string, meaning: string, sitter: Sitter];

/** A server that is only there to be drawn, at a port that its kind often has */
function server(port: number, more?: Partial<Conn>): Sitter & { conn: Conn } {
  const conn = { proto: "TCP", state: "LISTEN", port, local: "", remote: "", service: "", process: "", user: "", pid: null, ipv6: false, clients: 0 };
  return { port, conn: { ...conn, ...more } };
}

/** A berth that waits for the server of a port */
const berth = (port: number, label: string, start?: ExpectedPort["start"]): Sitter =>
  ({ port, expected: [{ port, label, now: { is: "missing" }, start }] });

const flask = server(5000, { framework: "Flask", clients: 1 });

export const FLEET: Record<VesselKind, Exhibit> = {
  frontend: ["Sailing boat", "A front end, such as Vite or Next.js", server(3000, { framework: "Vite", clients: 2 })],
  api: ["Ferry", "An API or another web server, such as Express or Django", server(4000, { framework: "Express" })],
  database: ["Tanker", "A database or a queue, such as PostgreSQL or Kafka", server(5432, { framework: "PostgreSQL" })],
  container: ["Freighter", "The port of a container, whatever runs in it", server(8081, { container_engine: "docker" })],
  forward: ["Yacht", "A forward, moored without clients and with a party aboard while it has some", server(9000, { forward: { kind: "ssh" }, clients: 3 })],
  plain: ["Trawler", "Any other program", server(8000)],
  ghost: ["Ghost ship", "A development server left over from earlier work", server(5173, { framework: "Vite", leftover: true })]
};

/** Any of them can look like this. */
export const AT_WORK: Exhibit = [
  "Hard at work", "A vessel that lies deep holds much in memory, and one that smokes a lot keeps the processor busy",
  server(8080, { framework: "Spring Boot", clients: 1, load: { memory_bytes: 3e9, processes: 1, cpu_percent: 180 } })
];

/** What the berth of a port says that the project expects */
export const BERTHS: Record<Word, Exhibit> = {
  missing: ["Empty berth", "A port that this project expects, as long as nothing listens there", berth(8025, "Mail")],
  starting: ["Pilot boat", "A server is on its way to an empty berth", berth(4000, "API", { is: "coming" })],
  late: [WORDS.late.word, "Its server was started more than a minute ago, and still nothing listens", berth(4000, "API", { is: "silent" })],
  failed: [WORDS.failed.word, "Its start ended with an error, and nothing listens", berth(4000, "API", { is: "ended", by: "", code: 1 })],
  taken: [
    WORDS.taken.word, "Another project or program lies where this project expects its own server",
    { ...flask, expected: [{ port: flask.port, label: "", now: { is: "taken", by: flask.conn, row: flask.conn } }] }
  ]
};
