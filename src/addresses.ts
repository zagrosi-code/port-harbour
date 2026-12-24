// Where a page can be reached. Nothing here touches VS Code or the page.

// A browser cannot talk to what usually answers at these ports.
const NOT_WEB_PORTS = new Set([
  20, 21, 22, 23, 445, 2049, 3389, // files, shells and desktops
  25, 110, 143, 465, 587, 993, 995, 6666, // mail and chat
  53, 389, 636, 2376, 4369, // names, directories, Docker over TLS and Erlang
  1433, 1521, 3306, 5432, 6379, 9300, 11211, 27017, 50000, // databases
  4222, 5672, 9092, 25565 // brokers and Minecraft
]);
const TLS_PORTS = new Set([443, 6443, 8443]);

export function mayServePages(port: number) {
  return !NOT_WEB_PORTS.has(port);
}

/** The address for programs on the listening machine. An IPv6 host comes in brackets. */
export function reachableAddress(host: string, port: number) {
  const plain = host.replace(/^\[::ffff:([\d.]+)\]$/, "$1");
  // Remote windows forward localhost, but neither a wildcard nor [::1].
  return `${["*", "0.0.0.0", "[::]", "[::1]"].includes(plain) ? "localhost" : plain}:${port}`;
}

/** `servedPort` is the server's own, behind any forward or container. */
export function pageUrl(address: string, servedPort: number) {
  return `${TLS_PORTS.has(servedPort) ? "https" : "http"}://${address}`;
}
