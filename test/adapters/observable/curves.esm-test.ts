/**
 * The samples behind every curve Plot can draw a line with.
 */

import type { CurveFactory } from 'd3';
import { curveSamples, pathCommands } from '@adapters/observable/curves';
import { describe, expect, it } from '@jest/globals';
import {
  curveBasis,
  curveBasisClosed,
  curveBasisOpen,
  curveCardinal,
  curveCardinalClosed,
  curveCardinalOpen,
  curveCatmullRom,
  curveCatmullRomClosed,
  curveCatmullRomOpen,
  curveMonotoneX,
  curveNatural,
  line,
} from 'd3';

const SAMPLES: [number, number][] = [[40, 310], [92, 60], [170, 240], [188, 20], [301, 150], [420, 95]];

function drawn(curve: CurveFactory): string {
  return line().curve(curve).digits(3)(SAMPLES) ?? '';
}

function samplesOf(d: string, expected: number | null = SAMPLES.length): [number, number][] | undefined {
  return curveSamples(pathCommands(d), expected, 0.0005)?.samples.map(({ x, y }) => [x, y]);
}

function expectClose(read: [number, number][] | undefined, wanted: [number, number][]): void {
  expect(read).toHaveLength(wanted.length);
  for (const [index, [x, y]] of (read ?? []).entries()) {
    expect(Math.abs(x - wanted[index][0])).toBeLessThan(0.02);
    expect(Math.abs(y - wanted[index][1])).toBeLessThan(0.02);
  }
}

describe('curveSamples', () => {
  it.each([
    ['basis', curveBasis],
    ['basis-open', curveBasisOpen],
    ['basis-closed', curveBasisClosed],
    ['cardinal-closed', curveCardinalClosed],
    ['catmull-rom-closed', curveCatmullRomClosed],
  ])('works %s back to its samples', (_, curve) => {
    expectClose(samplesOf(drawn(curve)), SAMPLES);
  });

  it.each([
    ['cardinal-open', curveCardinalOpen],
    ['catmull-rom-open', curveCatmullRomOpen],
  ])('reads the samples %s draws, which are all but the first and last', (_, curve) => {
    expectClose(samplesOf(drawn(curve)), SAMPLES.slice(1, -1));
  });

  it.each([
    ['cardinal', curveCardinal],
    ['catmull-rom', curveCatmullRom],
    ['monotone-x', curveMonotoneX],
    ['natural', curveNatural],
  ])('leaves %s to be read by its vertices', (_, curve) => {
    expect(samplesOf(drawn(curve))).toBeUndefined();
  });

  it('knows a basis curve without being told how many samples it has', () => {
    expectClose(samplesOf(drawn(curveBasis), null), SAMPLES);
  });

  it('refuses a curve whose two readings of a sample differ', () => {
    // One control point moved by two pixels.
    const bent = drawn(curveBasis).replace(/C([\d.]+),/, (_, x) => `C${Number(x) + 2},`);

    expect(samplesOf(bent)).toBeUndefined();
  });

  it('refuses a basis curve of another number of samples', () => {
    expect(samplesOf(drawn(curveBasis), SAMPLES.length + 1)).toBeUndefined();
  });
});
