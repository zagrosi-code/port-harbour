export function darken(hex: string, amt: number): string {
  return mixColor(hex, "#000000", amt);
}

export function lighten(hex: string, amt: number): string {
  return mixColor(hex, "#ffffff", amt);
}

export function desat(hex: string, amt: number): string {
  const [r, g, b] = parseHex(hex);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const nr = Math.round(r * (1 - amt) + lum * amt);
  const ng = Math.round(g * (1 - amt) + lum * amt);
  const nb = Math.round(b * (1 - amt) + lum * amt);
  return mixColor(`rgb(${nr},${ng},${nb})`, "#cdeaff", amt * 0.45);
}

export function mixColor(a: string, b: string, t: number): string {
  const pa = parseColor(a);
  const pb = parseColor(b);
  const r = Math.round(pa[0] * (1 - t) + pb[0] * t);
  const g = Math.round(pa[1] * (1 - t) + pb[1] * t);
  const bl = Math.round(pa[2] * (1 - t) + pb[2] * t);
  return `rgb(${r},${g},${bl})`;
}

export function parseColor(c: string): [number, number, number] {
  if (c.startsWith("#")) return parseHex(c);
  const m = c.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [0, 0, 0];
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16)
  ];
}
