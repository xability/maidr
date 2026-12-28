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
    return decode(Uint8Array.from(atob(encoded), char => char.charCodeAt(0)));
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
      const [from, to] = [x * channels, (y * width + x) * 4];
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
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

/** A Huffman code: how many codes each length has, and their symbols in order. */
interface Huffman {
  counts: number[];
  symbols: number[];
}

/** Builds the code a list of code lengths describes. */
function huffman(lengths: readonly number[]): Huffman {
  const counts = Array.from<number>({ length: 16 }).fill(0);
  for (const length of lengths)
    counts[length]++;
  counts[0] = 0;
  const symbols = lengths
    .map((length, symbol) => ({ length, symbol }))
    .filter(({ length }) => length > 0)
    .sort((a, b) => a.length - b.length || a.symbol - b.symbol)
    .map(({ symbol }) => symbol);
  return { counts, symbols };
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
  let [at, byte, bit] = [0, 0, 0];

  const take = (count: number): number => {
    let value = 0;
    for (let index = 0; index < count; index++) {
      if (byte >= packed.length)
        throw new RangeError('The stream is cut short.');
      value |= ((packed[byte] >> bit) & 1) << index;
      bit = (bit + 1) & 7;
      if (bit === 0)
        byte++;
    }
    return value;
  };
  const symbol = ({ counts, symbols }: Huffman): number => {
    let [code, first, index] = [0, 0, 0];
    for (let length = 1; length < 16; length++) {
      code |= take(1);
      if (code - counts[length] < first)
        return symbols[index + code - first];
      index += counts[length];
      first = (first + counts[length]) << 1;
      code <<= 1;
    }
    throw new RangeError('No such code.');
  };

  for (let last = false; !last;) {
    last = take(1) === 1;
    const kind = take(2);
    if (kind === 0) {
      if (bit !== 0) {
        bit = 0;
        byte++;
      }
      const length = packed[byte] | (packed[byte + 1] << 8);
      out.set(packed.subarray(byte + 4, byte + 4 + length), at);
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
            ? [lengths[lengths.length - 1], 3 + take(2)]
            : [0, next === 17 ? 3 + take(3) : 11 + take(7)];
        for (let time = 0; time < times; time++)
          lengths.push(repeated);
      }
      literals = huffman(lengths.slice(0, literalCount));
      distances = huffman(lengths.slice(literalCount));
    }

    for (let next = symbol(literals); next !== 256; next = symbol(literals)) {
      if (next < 256) {
        out[at++] = next;
        continue;
      }
      const length = LENGTH_BASE[next - 257] + take(LENGTH_BITS[next - 257]);
      const far = symbol(distances);
      const distance = DISTANCE_BASE[far] + take(DISTANCE_BITS[far]);
      // Byte by byte, since a copy may run into what it is writing.
      for (let copied = 0; copied < length; copied++, at++)
        out[at] = out[at - distance];
    }
  }
  return at === size ? out : null;
}
