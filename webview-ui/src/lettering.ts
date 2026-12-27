import type { Bitmap } from "./pixels";

/** The letters of the name, each a picture of its own. A dot is empty, and every other letter names an ink. */
export type Letters = Record<string, readonly string[]>;

/** Sets a word in them. */
export function lettering(word: string, letters: Letters, inks: Record<string, string>, { gap = 1, space = 4 } = {}): Bitmap {
  const height = Object.values(letters)[0].length;
  const pictures = [...word].map((letter) => letters[letter] ?? Array<string>(height).fill(".".repeat(space - gap)));
  return { rows: Array.from({ length: height }, (_, y) => pictures.map((rows) => rows[y]).join(".".repeat(gap))), inks };
}
