/**
 * @jest-environment jsdom
 */

/**
 * A candlestick given one positional selector per candle and kind.
 *
 * py-maidr names a gapped mplfinance chart's paths by position (#749): a row
 * of NaN prices still draws a body and two wicks, so each emitted candle's
 * paths are `g[id=...] > path:nth-child(k)`. The trace used to resolve those
 * lists one selector at a time and insert a hidden copy after each element
 * before resolving the next, so `:nth-child(k)` counted the copies of the
 * candles before it (#1004). Measured in Chromium with py-maidr's output for
 * eight candles and one gap: 18 of the 21 selectors resolved to a copy or to
 * another candle's path.
 *
 * The SVG here is the one mplfinance draws: one group of bodies, one group of
 * wicks with every low before every high.
 */

import type { MaidrLayer } from '@type/grammar';
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { Candlestick } from '@model/candlestick';
import { TraceType } from '@type/grammar';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Candles drawn, the gap included. */
const DRAWN = 8;
/** The row of NaN prices: drawn, but left out of the data. */
const GAP = 3;
const ROWS = Array.from({ length: DRAWN }, (_, row) => row).filter(row => row !== GAP);

const BODY = 'g[id=\'body\'] > path';
const WICK = 'g[id=\'wick\'] > path';

/**
 * The paths, each tagged with what it draws.
 * @returns The SVG markup
 */
function chart(): string {
  const bodies = Array.from({ length: DRAWN }, (_, row) => `<path data-k="body-${row}" d="M0 0"/>`);
  const lows = Array.from({ length: DRAWN }, (_, row) => `<path data-k="low-${row}" d="M0 0"/>`);
  const highs = Array.from({ length: DRAWN }, (_, row) => `<path data-k="high-${row}" d="M0 0"/>`);
  return `<svg xmlns="${SVG_NS}"><g id="body">${bodies.join('')}</g>`
    + `<g id="wick">${lows.join('')}${highs.join('')}</g></svg>`;
}

/**
 * The layer py-maidr emits for the gapped chart.
 * @returns The layer
 */
function layer(): MaidrLayer {
  return {
    id: 'candlestick',
    type: TraceType.CANDLESTICK,
    axes: { x: { label: 'Date' }, y: { label: 'Price' } },
    data: ROWS.map(row => ({
      value: `d${row}`,
      open: 10 + row,
      high: 20 + row,
      low: 5 + row,
      close: 12 + row,
      volume: 1,
      volatility: 15,
    })),
    selectors: {
      body: ROWS.map(row => `${BODY}:nth-child(${row + 1})`),
      wickLow: ROWS.map(row => `${WICK}:nth-child(${row + 1})`),
      wickHigh: ROWS.map(row => `${WICK}:nth-child(${DRAWN + row + 1})`),
    },
  } as MaidrLayer;
}

/**
 * What each candle's volatility cell outlines: its high, body and low.
 * @param trace - The candlestick
 * @returns Per candle, the tags of the elements in that cell
 */
function volatilityCells(trace: Candlestick): string[][] {
  const grid = (trace as unknown as { highlightValues: (SVGElement | SVGElement[])[][] }).highlightValues;
  // Row 0 of every candle's navigation order is its volatility.
  return grid[0].map(cell => (Array.isArray(cell) ? cell : [cell]).map(
    element => element.getAttribute('data-k') ?? '?',
  ));
}

describe('a candlestick named by positional selectors', () => {
  beforeEach(() => {
    // jsdom lays nothing out; the derived open and close edges need a box.
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      value: () => ({ x: 0, y: 0, width: 2, height: 4 }),
      configurable: true,
    });
    document.body.innerHTML = chart();
  });

  afterEach(() => {
    Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
    document.body.innerHTML = '';
  });

  test('each candle outlines its own high, body and low', () => {
    const trace = new Candlestick(layer());

    expect(volatilityCells(trace)).toEqual(
      ROWS.map(row => [`high-${row}`, `body-${row}`, `low-${row}`]),
    );
    trace.dispose();
  });

  test('every element outlined is a hidden copy, not the drawn path', () => {
    const trace = new Candlestick(layer());

    const grid = (trace as unknown as { highlightValues: (SVGElement | SVGElement[])[][] }).highlightValues;
    for (const cell of grid[0]) {
      for (const element of Array.isArray(cell) ? cell : [cell]) {
        expect(element.hasAttribute('data-maidr-owned')).toBe(true);
      }
    }
    trace.dispose();
  });

  test('disposing leaves exactly the drawn paths', () => {
    const trace = new Candlestick(layer());

    trace.dispose();

    expect(document.querySelectorAll('[data-maidr-owned]')).toHaveLength(0);
    expect(document.querySelectorAll('path')).toHaveLength(DRAWN * 3);
  });

  test('range selectors with no gap still outline each candle', () => {
    // The shape py-maidr emits for a chart without a gap: one selector per
    // kind, which resolves in one query and was never affected.
    const all = Array.from({ length: DRAWN }, (_, row) => row);
    const trace = new Candlestick({
      ...layer(),
      data: all.map(row => ({
        value: `d${row}`,
        open: 10 + row,
        high: 20 + row,
        low: 5 + row,
        close: 12 + row,
        volume: 1,
        volatility: 15,
      })),
      selectors: {
        body: BODY,
        wickLow: `${WICK}:nth-child(-n+${DRAWN})`,
        wickHigh: `${WICK}:nth-child(n+${DRAWN + 1})`,
      },
    } as MaidrLayer);

    expect(volatilityCells(trace)).toEqual(
      all.map(row => [`high-${row}`, `body-${row}`, `low-${row}`]),
    );
    trace.dispose();
  });
});
