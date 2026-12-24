// Text for people to read. Nothing here touches VS Code or the page.

/** Shows by a mark at the end that something of a longer text is missing. */
export function truncate(text: string, longest: number) {
  return text.length > longest ? text.slice(0, longest - 1) + "…" : text;
}
