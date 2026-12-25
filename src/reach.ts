// Who can reach a listener, as far as its address, Docker and the tunnels that run here tell. A firewall may still keep
// others out. `rust/src/reach.rs` says the same, and the tests of both read `rust/tests/listeners.json`.
import { mayHoldData } from "./addresses";
import { isLoopback, type Published } from "./docker";
import { isListener, rowHost, type SocketRow } from "./listeners";

/** From the most to the fewest. */
const REACHES = ["Internet", "Network", "Localhost"] as const;
export type Reach = (typeof REACHES)[number];

/**
 * Only for TCP: a socket for datagrams may be a client's. "Internet" is for what anybody can open, not for a tunnel that
 * asks its guests for something or may do so.
 */
export function reachOf(row: SocketRow, published?: Published): Reach | undefined {
  if (!isListener(row)) return undefined;
  if (row.internet && !row.opened_to) return "Internet";
  return row.internet || isOpen(row, published) ? "Network" : "Localhost";
}

function isOpen(row: SocketRow, published?: Published) {
  return !isLoopback(rowHost(row)) && !turnsOthersAway(row, published);
}

/**
 * On macOS, Lima has to listen for everyone to get a port below 1024, and then takes only the connections that Docker
 * lets in. A rule of the user's own that opens such a port looks the same, and does so on Linux too. Everywhere else the
 * listener decides: Docker may list an address inside a virtual machine.
 */
function turnsOthersAway({ port, process }: SocketRow, published?: Published) {
  return Boolean(published?.isLocal) && port < 1024 && process === "limactl";
}

/** The more open of two, such as those of one server on IPv4 and IPv6. */
export function wider(one?: Reach, other?: Reach) {
  return REACHES.find((reach) => reach === one || reach === other);
}

/** Whether lower-case `text` starts a word for it. What the internet reaches, the network does too. */
export function isCalled(reach: Reach, text: string) {
  const words = reach === "Internet" ? ["internet", "network"] : [reach.toLowerCase()];
  return words.some((word) => word.startsWith(text));
}

/** What a tunnel asks its guests for. */
const ASKED = new Map([["account", "an account"], ["password", "a password"], ["token", "a token"]]);

function tunnelNote({ internet: tool, opened_to: guests }: SocketRow) {
  if (!tool) return "";
  if (!guests) return `${tool} opens it to the internet through a tunnel.`;
  const asked = ASKED.get(guests);
  return `${tool} opens it through a tunnel${asked ? ` that asks for ${asked}` : ". Who gets in is not known"}.`;
}

/** Who opens a listener to others, and what may still keep them out. */
export function reachNote(row: SocketRow, published?: Published) {
  if (!isListener(row)) return "";
  return [
    tunnelNote(row),
    isOpen(row, published) && "Others on the network can connect, unless a firewall keeps them out."
  ].filter(Boolean).join(" ");
}

/**
 * The ports as `docker run` and Compose take them, to keep a database or a queue that the network can reach local. A
 * tunnel would still lead to it.
 */
export function localMapping(row: SocketRow, published?: Published) {
  return published && !published.isLocal && mayHoldData(published.port)
    && isListener(row) && !row.internet && isOpen(row, published)
    && `127.0.0.1:${row.port}:${published.port}`;
}
