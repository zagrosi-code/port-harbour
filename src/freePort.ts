// Finds a port that nobody has. It never listens where the network could reach it, so nobody is let in and no firewall
// asks. Nothing here touches VS Code.
import * as net from "node:net";
import { mayServePages } from "./addresses";

const HOSTS = ["127.0.0.1", "::1"];
/** On Windows even a port that nobody has takes two seconds to refuse. Whoever is there answers at once. */
const ANSWER_MS = 300;
const MOST_TRIALS = 20;
/** Browsers open no page at these. */
const REFUSED = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080
]);

/** The next port after this one that is not in use, as far as `isUsed` and a trial tell. */
export async function nextFree(port: number, isUsed: (port: number) => boolean): Promise<number | undefined> {
  let trials = 0;
  // Up to 1023 only the system may listen.
  for (let next = port < 1024 ? port + 8000 : port + 1; next <= 65535 && trials < MOST_TRIALS; next++) {
    if (REFUSED.has(next) || !mayServePages(next) || isUsed(next)) continue;
    trials++;
    if (await isFree(next)) return next;
  }
  return undefined;
}

/**
 * Whether nobody has a port of this computer. One trial does not tell: beside somebody who listens at every address,
 * macOS lets another one listen at a local address, but whoever is there answers. And whoever only keeps the port does
 * not answer, but then nobody else can listen.
 */
export async function isFree(port: number) {
  const answers = await Promise.all(HOSTS.map((host) => answersAt(port, host)));
  return !answers.includes(true) && !(await Promise.all(HOSTS.map((host) => canListen(port, host)))).includes(false);
}

function answersAt(port: number, host: string) {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect({ port, host });
    const end = (answers: boolean) => {
      clearTimeout(patience);
      socket.destroy();
      resolve(answers);
    };
    const patience = setTimeout(end, ANSWER_MS, false);
    socket.on("connect", () => end(true));
    socket.on("error", () => end(false));
  });
}

/** Listens for a moment. An address that this computer does not have is in nobody's way. */
function canListen(port: number, host: string) {
  return new Promise<boolean>((resolve) => {
    const server = net.createServer((socket) => socket.destroy());
    server.on("error", ({ code }: NodeJS.ErrnoException) => resolve(code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT"));
    server.listen({ port, host }, () => server.close(() => resolve(true)));
  });
}
