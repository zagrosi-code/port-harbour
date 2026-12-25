// Text for people to read. Nothing here touches VS Code or the page.

/** Shows by a mark at the end that something of a longer text is missing. */
export function truncate(text: string, longest: number) {
  // An emoji takes two places, and half of one is no character.
  return text.length > longest ? text.slice(0, longest - 1).replace(/[\uD800-\uDBFF]$/, "") + "…" : text;
}

/**
 * Text from outside as one short line. Control characters could steer a terminal, and direction marks turn a name
 * around. VS Code would make a link that runs a command from "](" and an icon from "$(".
 */
export function plainText(value: unknown, longest = 200): string {
  if (typeof value !== "string") return "";
  const line = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").replace(/\](?=\()|\$(?=\()/g, "$& ").trim();
  return truncate(line, longest);
}

/** Such as "port 3000" or "ports 3000, 3001". */
export function portsLabel(ports: readonly number[]) {
  return `port${ports.length > 1 ? "s" : ""} ${ports.join(", ")}`;
}

/** Such as "1 image" or "3 images". A count can be more than a number, as in "3+". */
export function counted(count: number | string, noun: string, nouns = `${noun}s`) {
  return `${count} ${String(count) === "1" ? noun : nouns}`;
}
