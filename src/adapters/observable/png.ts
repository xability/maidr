/**
 * Reads the pixels of a PNG held in a data URL.
 *
 * Plot draws a `raster` on a canvas and leaves only `canvas.toDataURL()` in the
 * chart. A browser decodes that asynchronously, and a chart is converted at
 * once, so the image is decoded here. Only what a canvas writes is read: eight
 * bits a channel, with or without alpha, not interlaced.
 */

/** A decoded image, four bytes a pixel, top row first. */
export interface Pixels {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** The most pixels an image may have to be read. */
const MOST_PIXELS = 4_000_000;

/** The extra bits and base of each length and distance code of DEFLATE. */
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/** The order a block writes the lengths of its code lengths in. */
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/**
 * Decodes a PNG data URL.
 *
 * @param url - The image's address.
 * @returns Its pixels, or `null` when it is not a PNG a canvas writes.
 */
export function readPng(url: string | null): Pixels | null {
  const encoded = /^data:image\/png;base64,(.+)$/s.exec(url ?? '')?.[1];
  if (!encoded)
    return null;
  try {
    const text = atob(encoded);
    const file = new Uint8Array(text.length);
    for (let at = 0; at < text.length; at++)
      file[at] = text.charCodeAt(at);
    return decode(file);
  } catch {
    // Not base64, or cut short.
    return null;
  }
}

/** Decodes a PNG file; see {@link readPng}. */
function decode(file: Uint8Array): Pixels | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let [width, height, channels] = [0, 0, 0];
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 12 <= file.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const [depth, color, , , interlaced] = body.subarray(8);
      channels = color === 6 ? 4 : color === 2 ? 3 : 0;
      if (depth !== 8 || channels === 0 || interlaced !== 0 || width * height > MOST_PIXELS)
        return null;
    } else if (type === 'IDAT') {
      parts.push(body);
    } else if (type === 'IEND') {
      break;
    }
    at += length + 12;
  }
  if (width === 0 || height === 0 || parts.length === 0)
    return null;

  const packed = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let filled = 0;
  for (const part of parts) {
    packed.set(part, filled);
    filled += part.length;
  }
  const rowLength = width * channels;
  // The two bytes in front are zlib's own.
  const rows = inflate(packed.subarray(2), (rowLength + 1) * height);
  return rows && { width, height, rgba: unfilter(rows, width, height, channels) };
}

/** Undoes the prediction each row of a PNG is written with. */
function unfilter(rows: Uint8Array, width: number, height: number, channels: number): Uint8Array {
  const rowLength = width * channels;
  const rgba = new Uint8Array(width * height * 4);
  let above = new Uint8Array(rowLength);
  for (let y = 0; y < height; y++) {
    const start = y * (rowLength + 1);
    const filter = rows[start];
    const row = rows.slice(start + 1, start + 1 + rowLength);
    for (let i = 0; i < rowLength; i++) {
      const left = i < channels ? 0 : row[i - channels];
      const up = above[i];
      const corner = i < channels ? 0 : above[i - channels];
      row[i] += filter === 1
        ? left
        : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, corner) : 0;
    }
    for (let x = 0; x < width; x++) {
      const from = x * channels;
      const to = (y * width + x) * 4;
      rgba[to] = row[from];
      rgba[to + 1] = row[from + 1];
      rgba[to + 2] = row[from + 2];
      rgba[to + 3] = channels === 4 ? row[from + 3] : 255;
    }
    above = row;
  }
  return rgba;
}

/** The neighbour nearest to what the three together predict. */
function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner;
  const a = Math.abs(guess - left);
  const b = Math.abs(guess - up);
  const c = Math.abs(guess - corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

/** A Huffman code, as a table of what every run of `longest` bits starts with. */
interface Huffman {
  longest: number;
  /** The symbol, times 16, plus the length of its code; 0 where there is none. */
  table: Uint16Array;
}

/** Builds the code a list of code lengths describes. */
function huffman(lengths: readonly number[]): Huffman {
  const longest = Math.max(1, ...lengths);
  const table = new Uint16Array(1 << longest);
  let code = 0;
  for (let length = 1; length <= longest; length++, code <<= 1) {
    for (const [symbol, own] of lengths.entries()) {
      if (own !== length)
        continue;
      // A code is written from its highest bit, everything else from its lowest.
      let start = 0;
      for (let bit = 0; bit < length; bit++)
        start |= ((code >> bit) & 1) << (length - 1 - bit);
      for (let place = start; place < table.length; place += 1 << length)
        table[place] = symbol << 4 | length;
      code++;
    }
  }
  return { longest, table };
}

/**
 * Inflates a DEFLATE stream (RFC 1951).
 *
 * @param packed - The stream.
 * @param size   - How many bytes it holds.
 * @returns The bytes, or `null` when the stream is not of that size.
 */
function inflate(packed: Uint8Array, size: number): Uint8Array | null {
  const out = new Uint8Array(size);
  // `held` keeps the next `count` bits of the stream, lowest first.
  let [at, byte, held, count] = [0, 0, 0, 0];

  /** Reads ahead. Past the end come zeros, which `drop` refuses to use. */
  const fill = (bits: number): void => {
    for (; count < bits; count += 8)
      held |= (packed[byte++] ?? 0) << count;
  };
  const drop = (bits: number): void => {
    held >>>= bits;
    count -= bits;
    if (byte - (count >> 3) > packed.length)
      throw new RangeError('The stream is cut short.');
  };
  const take = (bits: number): number => {
    fill(bits);
    const value = held & ((1 << bits) - 1);
    drop(bits);
    return value;
  };
  const symbol = ({ longest, table }: Huffman): number => {
    fill(longest);
    const entry = table[held & ((1 << longest) - 1)];
    if (entry === 0)
      throw new RangeError('No such code.');
    drop(entry & 15);
    return entry >> 4;
  };

  for (let last = false; !last;) {
    last = take(1) === 1;
    const kind = take(2);
    if (kind === 0) {
      // It starts at a whole byte, some of which may have been read ahead.
      byte -= count >> 3;
      [held, count] = [0, 0];
      const length = packed[byte] | (packed[byte + 1] << 8);
      const stored = packed.subarray(byte + 4, byte + 4 + length);
      if (stored.length !== length)
        throw new RangeError('The stream is cut short.');
      out.set(stored, at);
      byte += 4 + length;
      at += length;
      continue;
    }

    let literals: Huffman;
    let distances: Huffman;
    if (kind === 1) {
      literals = huffman(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
      distances = huffman(Array.from<number>({ length: 30 }).fill(5));
    } else {
      const [literalCount, distanceCount, codeCount] = [take(5) + 257, take(5) + 1, take(4) + 4];
      const codeLengths = Array.from<number>({ length: 19 }).fill(0);
      for (const place of CODE_ORDER.slice(0, codeCount))
        codeLengths[place] = take(3);
      const code = huffman(codeLengths);
      const lengths: number[] = [];
      while (lengths.length < literalCount + distanceCount) {
        const next = symbol(code);
        const [repeated, times] = next < 16
          ? [next, 1]
          : next === 16
            ? [lengths[lengths.length - 1] ?? 0, 3 + take(2)]
            : [0, next === 17 ? 3 + take(3) : 11 + take(7)];
        for (let time = 0; time < times; time++)
          lengths.push(repeated);
      }
      literals = huffman(lengths.slice(0, literalCount));
      distances = huffman(lengths.slice(literalCount));
    }

    for (let next = symbol(literals); next !== 256; next = symbol(literals)) {
      if (at >= size)
        throw new RangeError('The stream holds more than the image.');
      if (next < 256) {
        out[at++] = next;
        continue;
      }
      const length = LENGTH_BASE[next - 257] + take(LENGTH_BITS[next - 257]);
      const far = symbol(distances);
      const distance = DISTANCE_BASE[far] + take(DISTANCE_BITS[far]);
      if (distance > at)
        throw new RangeError('A copy from before the start.');
      // Byte by byte, since a copy may run into what it is writing.
      for (let copied = 0; copied < length; copied++, at++)
        out[at] = out[at - distance];
    }
  }
  return at === size ? out : null;
}
