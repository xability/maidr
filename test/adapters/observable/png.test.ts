/**
 * The PNG decoder a raster is read with, against images zlib packed.
 */

import type { ZlibOptions } from 'node:zlib';
import { Buffer } from 'node:buffer';
import { constants, deflateSync } from 'node:zlib';
import { readPng } from '@adapters/observable/png';
import { describe, expect, it } from '@jest/globals';

const [WIDTH, HEIGHT] = [60, 45];

function chunk(type: string, body: Uint8Array): Uint8Array {
  const bytes = Buffer.alloc(body.length + 12);
  bytes.writeUInt32BE(body.length);
  bytes.write(type, 4, 'latin1');
  bytes.set(body, 8);
  return bytes;
}

interface Drawn { channels?: 3 | 4; filter?: number; depth?: number; interlaced?: number; zlib?: ZlibOptions }

/** A colour that repeats enough to be packed by reference, and not only so. */
function sample(x: number, y: number, channel: number): number {
  return channel === 3 ? 255 - (y % 3) : (x * 7 + y * y * 3 + channel * 50 + (x * y) % 11) % 256;
}

/** Writes an image, and the stream inside it. */
function drawn({ channels = 4, filter = 0, depth = 8, interlaced = 0, zlib = {} }: Drawn = {}): { url: (packed?: Uint8Array) => string; packed: Uint8Array } {
  const length = WIDTH * channels;
  const at = (x: number, y: number): number => x < 0 || y < 0 ? 0 : sample(Math.floor(x / channels), y, x % channels);
  const raw = Buffer.alloc(HEIGHT * (length + 1));
  for (let y = 0; y < HEIGHT; y++) {
    raw[y * (length + 1)] = filter;
    for (let x = 0; x < length; x++) {
      const [left, up, corner] = [at(x - channels, y), at(x, y - 1), x < channels ? 0 : at(x - channels, y - 1)];
      const guess = left + up - corner;
      const nearest = [left, up, corner].reduce((best, value) => Math.abs(guess - value) < Math.abs(guess - best) ? value : best);
      const predicted = [0, left, up, (left + up) >> 1, nearest][filter];
      raw[y * (length + 1) + 1 + x] = (at(x, y) - predicted) & 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([depth, channels === 4 ? 6 : 2, 0, 0, interlaced], 8);
  const packed = deflateSync(raw, zlib);
  return {
    packed,
    url: (stream = packed) => `data:image/png;base64,${Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      // In two parts, as a canvas splits a large one.
      chunk('IDAT', stream.subarray(0, 20)),
      chunk('IDAT', stream.subarray(20)),
      chunk('IEND', new Uint8Array()),
    ]).toString('base64')}`,
  };
}

function expected(channels: 3 | 4): number[] {
  return Array.from({ length: WIDTH * HEIGHT * 4 }, (_, i) => {
    const [pixel, channel] = [i >> 2, i & 3];
    return channel === 3 && channels === 3 ? 255 : sample(pixel % WIDTH, Math.floor(pixel / WIDTH), channel);
  });
}

function expectRead(image: Drawn): void {
  const pixels = readPng(drawn(image).url());

  expect([pixels?.width, pixels?.height]).toEqual([WIDTH, HEIGHT]);
  expect(Array.from(pixels?.rgba ?? [])).toEqual(expected(image.channels ?? 4));
}

describe('readPng', () => {
  it.each([
    ['stored', { level: 0 }],
    ['fixed', { strategy: constants.Z_FIXED }],
    ['dynamic', { level: 9 }],
    ['literal-only', { strategy: constants.Z_HUFFMAN_ONLY }],
  ])('reads %s blocks', (_, zlib) => {
    expectRead({ zlib });
  });

  it.each([0, 1, 2, 3, 4])('undoes row filter %i', (filter) => {
    expectRead({ filter });
    expectRead({ filter, channels: 3 });
  });

  it('gives an image without alpha full opacity', () => {
    expectRead({ channels: 3 });
  });

  it.each([
    ['stored', { level: 0 }],
    ['fixed', { strategy: constants.Z_FIXED }],
    ['dynamic', { level: 9 }],
  ])('refuses %s blocks that are cut short', (_, zlib) => {
    const { packed, url } = drawn({ zlib });

    // Without the four bytes of checksum, which are not read.
    expect(readPng(url(packed.subarray(0, -4)))).not.toBeNull();
    for (const kept of [1, 40, Math.floor(packed.length / 2), packed.length - 7])
      expect(readPng(url(packed.subarray(0, kept)))).toBeNull();
  });

  it('refuses a stream of another size than the image', () => {
    const { url } = drawn();

    expect(readPng(url(deflateSync(Buffer.alloc(10))))).toBeNull();
    expect(readPng(url(deflateSync(Buffer.alloc(100_000))))).toBeNull();
  });

  it('refuses what a canvas does not write', () => {
    expect(readPng(drawn({ depth: 16 }).url())).toBeNull();
    expect(readPng(drawn({ interlaced: 1 }).url())).toBeNull();
    expect(readPng('https://example.com/image.png')).toBeNull();
    expect(readPng('data:image/png;base64,***')).toBeNull();
    expect(readPng(null)).toBeNull();
  });
});
