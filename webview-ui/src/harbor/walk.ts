/** Where someone is who walks a path to its end and back, again and again. */
export function walk(distance: number, path: number) {
  const phase = distance % (path * 2);
  return phase < path
    ? { along: phase, direction: 1 }
    : { along: path * 2 - phase, direction: -1 };
}
