// A picture that is painted by code, pixel by pixel, and written as a PNG or, in one colour, as an SVG.
import { deflateSync, crc32 } from "node:zlib";

/** Red, green, blue and how much it covers, from #rrggbb, #rrggbbaa, rgb() or rgba() */
function channels(color) {
  if (color[0] === "#") {
    // A shorter one would be read as another colour.
    if (color.length !== 7 && color.length !== 9) throw new Error(`Not a colour of six or eight digits: ${color}`);
    return [1, 3, 5, 7].map((at) => (color.length > at ? parseInt(color.slice(at, at + 2), 16) : 255));
  }
  const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
  return [r, g, b, a * 255];
}

export class PixelFile {
  /** @param {string} [ground] without it, the picture is empty */
  constructor(width, height, ground) {
    [this.width, this.height] = [width, height];
    this.data = new Uint8ClampedArray(width * height * 4);
    if (ground) this.rect(0, 0, width, height, ground);
  }

  /** Paints a rectangle in a colour such as #0b1f4d, or #0b1f4d80, which lets half of what is below through. */
  rect(x, y, w, h, color) {
    const [r, g, b, a] = channels(color);
    for (let j = Math.max(0, y); j < Math.min(this.height, y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(this.width, x + w); i++) {
        const at = (j * this.width + i) * 4;
        const [over, under] = [a / 255, (this.data[at + 3] / 255) * (1 - a / 255)];
        for (const [c, value] of [r, g, b].entries()) this.data[at + c] = (value * over + this.data[at + c] * under) / (over + under || 1);
        this.data[at + 3] = (over + under) * 255;
      }
    }
    return this;
  }

  /** Paints a picture in letters, each of its pixels this many wide. */
  put({ rows, inks }, x, y, times = 1) {
    for (const [dy, row] of rows.entries()) {
      for (const [dx, letter] of [...row].entries()) {
        if (inks[letter]) this.rect(x + dx * times, y + dy * times, times, times, inks[letter]);
      }
    }
    return this;
  }

  png(times = 1) {
    const [w, h] = [this.width * times, this.height * times];
    const lines = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const from = (Math.floor(y / times) * this.width + Math.floor(x / times)) * 4;
        lines.set(this.data.subarray(from, from + 4), y * (w * 4 + 1) + 1 + x * 4);
      }
    }
    const chunk = (type, body) => {
      const named = Buffer.concat([Buffer.from(type, "latin1"), body]);
      const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
      length.writeUInt32BE(body.length);
      sum.writeUInt32BE(crc32(named));
      return Buffer.concat([length, named, sum]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0);
    head.writeUInt32BE(h, 4);
    head.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(lines, { level: 9 })), chunk("IEND", Buffer.alloc(0))
    ]);
  }

  /** What is painted, in the colour of whoever shows it */
  svg() {
    let d = "";
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const start = x;
        while (x < this.width && this.data[(y * this.width + x) * 4 + 3]) x++;
        if (x > start) d += `M${start} ${y}h${x - start}v1H${start}z`;
      }
    }
    const size = `width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" ${size} fill="currentColor" shape-rendering="crispEdges"><path d="${d}"/></svg>\n`;
  }
}
