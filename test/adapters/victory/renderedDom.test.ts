/**
 * Tagging checked against the markup Victory really renders.
 *
 * The other two suites build their DOM by hand, which keeps them fast but
 * also means they only ever assert what this adapter already believes about
 * Victory. Every selector strategy in `selectors.ts` is a claim about
 * somebody else's markup — that an area is one `<path role="presentation">`,
 * that `VictoryStack` paints its bands back to front, that only an error bar's
 * lines carry `data-type`, that a polar axis is the one presentation path
 * without a `transform` — and a hand-built fixture cannot falsify any of them.
 *
 * So this suite renders the real components and runs the real extraction and
 * tagging over the result. It is the file that fails when a Victory upgrade
 * changes the markup, which is the failure that would otherwise reach a reader
 * as a chart that announces correctly and highlights nothing.
 */

import type { NotificationService } from '@service/notification';
import type { ErrorBarPoint, HistogramPoint, MaidrLayer, SegmentedPoint } from '@type/grammar';
import type { TraceState } from '@type/state';
import type { ReactElement } from 'react';
import { extractVictoryLayers, toMaidrLayer } from '@adapters/victory/converters';
import { tagLayerElements } from '@adapters/victory/selectors';
import { describe, expect, it, jest } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { TextService } from '@service/text';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  VictoryArea,
  VictoryBar,
  VictoryBoxPlot,
  VictoryChart,
  VictoryErrorBar,
  VictoryGroup,
  VictoryHistogram,
  VictoryLabel,
  VictoryLine,
  VictoryPolarAxis,
  VictoryScatter,
  VictoryStack,
} from 'victory';
import { withPageDocument } from '../d3/pageDocument';

const SCOPE = '#mv ';

/**
 * Renders `children`, extracts its layers, and tags the rendered svg — the
 * same three steps `useVictoryAdapter` performs on mount.
 */
function renderAndTag(children: ReactElement): { doc: Document; layers: MaidrLayer[] } {
  const dom = new JSDOM(
    `<!doctype html><body><div id="mv">${renderToStaticMarkup(children)}</div></body>`,
  );
  const doc = dom.window.document as unknown as Document;
  const svg = doc.querySelector('svg') as unknown as SVGElement;

  const claimed = new Set<Element>();
  const layers = extractVictoryLayers(children).map((layer, index) =>
    toMaidrLayer(layer, tagLayerElements(svg, layer, index, claimed, SCOPE)));

  return { doc, layers };
}

/** Resolves a layer's selectors the way the model does, one series at a time. */
function resolveSeries(doc: Document, layer: MaidrLayer): Element[][] {
  const selectors = layer.selectors as string[];
  return selectors.map(selector => Array.from(doc.querySelectorAll(selector)));
}

describe('victory area', () => {
  it('tags the one path an area renders', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryArea, { data: [{ x: 1, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 5 }] }),
    ));

    expect(layers[0].type).toBe(TraceType.AREA);
    expect(resolveSeries(doc, layers[0])).toEqual([[expect.anything()]]);
  });
});

describe('victory stacked area', () => {
  it('binds band 0 to the bottom band despite the reversed render order', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(
        VictoryStack,
        null,
        createElement(VictoryArea, { key: 'a', name: 'Solar', data: [{ x: 1, y: 2 }, { x: 2, y: 3 }] }),
        createElement(VictoryArea, { key: 'b', name: 'Wind', data: [{ x: 1, y: 1 }, { x: 2, y: 4 }] }),
      ),
    ));

    expect(layers[0].type).toBe(TraceType.STACKED_AREA);
    const [solar, wind] = resolveSeries(doc, layers[0]);
    expect(solar).toHaveLength(1);
    expect(wind).toHaveLength(1);

    // The bottom band's top edge is drawn at the first series' own values, the
    // upper band's at the running total, so the y of the first vertex says
    // which band each selector actually found. `VictoryStack` paints the
    // topmost band first, so getting this backwards is the live risk.
    expect(firstVertexY(solar[0])).toBeGreaterThan(firstVertexY(wind[0]));
  });

  /** The y of a path's initial moveto — smaller is higher up the chart. */
  function firstVertexY(path: Element): number {
    const match = (path.getAttribute('d') ?? '').match(/M\s*-?[\d.]+[,\s]+(-?[\d.]+)/);
    return match ? Number.parseFloat(match[1]) : Number.NaN;
  }
});

describe('victory horizontal box plot', () => {
  // The example page's summaries, drawn on their side: Victory puts A at the
  // bottom of the chart and C at the top.
  const BOXES = [
    { x: 'A', min: 2, q1: 5, median: 8, q3: 12, max: 16 },
    { x: 'B', min: 4, q1: 7, median: 10, q3: 14, max: 20 },
    { x: 'C', min: 1, q1: 4, median: 6, q3: 9, max: 13 },
  ];

  /** The sections a reader steps through, by their column in the trace. */
  const SECTIONS = { min: 1, q1: 2, q2: 3, q3: 4, max: 5 };

  /** What the trace says and outlines at each box, in the order Up reads them. */
  interface BoxReading {
    group: string;
    values: Record<keyof typeof SECTIONS, number>;
    outlines: Record<keyof typeof SECTIONS, Element | null>;
  }

  function readBoxes(
    chart: ReactElement = createElement(
      VictoryChart,
      { horizontal: true },
      createElement(VictoryBoxPlot, { data: BOXES, boxWidth: 20 }),
    ),
  ): BoxReading[] {
    const { doc, layers } = renderAndTag(chart);
    expect(layers[0].type).toBe(TraceType.BOX);

    return withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const readings = BOXES.map((_, row) => {
        const reading = { group: '', values: {}, outlines: {} } as BoxReading;
        for (const [section, col] of Object.entries(SECTIONS) as [keyof typeof SECTIONS, number][]) {
          trace.moveToIndex(row, col);
          const { state } = trace;
          if (state.empty || state.type !== 'trace')
            throw new Error('the box plot has no reading here');
          reading.group = String(state.text.main.value);
          reading.values[section] = Number(state.text.cross?.value);
          const element = state.highlight.empty ? null : state.highlight.elements;
          reading.outlines[section] = Array.isArray(element) ? element[0] : element;
        }
        return reading;
      });
      trace.dispose();
      return readings;
    });
  }

  /** Where a drawn part runs from left to right, and the screen y of its middle. */
  function across(part: Element | null): { left: number; right: number; middle: number } {
    const at = (name: string): number => Number(part?.getAttribute(name));
    if (part?.tagName.toLowerCase() === 'rect') {
      return { left: at('x'), right: at('x') + at('width'), middle: at('y') + at('height') / 2 };
    }
    return {
      left: Math.min(at('x1'), at('x2')),
      right: Math.max(at('x1'), at('x2')),
      middle: (at('y1') + at('y2')) / 2,
    };
  }

  it('outlines each section at the value announced for it', () => {
    for (const { values, outlines } of readBoxes()) {
      // Every section is outlined by a part the chart drew.
      const parts = Object.values(outlines).map(across);
      expect(parts.every(part => Number.isFinite(part.left) && Number.isFinite(part.middle))).toBe(true);
      // The caps are drawn across the whisker, which runs along the page.
      const min = across(outlines.min);
      const max = across(outlines.max);
      expect([min.right - min.left, max.right - max.left]).toEqual([0, 0]);
      // Each part lies where its value does along the whisker's span: the
      // caps at its ends, the 25% half of the box from the first quartile and
      // the 75% half up to the third, the median line in between.
      const along = (x: number): number => (x - min.left) / (max.left - min.left);
      const share = (value: number): number => (value - values.min) / (values.max - values.min);
      expect(along(across(outlines.q1).left)).toBeCloseTo(share(values.q1), 6);
      expect(along(across(outlines.q2).left)).toBeCloseTo(share(values.q2), 6);
      expect(along(across(outlines.q3).right)).toBeCloseTo(share(values.q3), 6);
      // All on the one box.
      expect(parts.every(part => Math.abs(part.middle - parts[0].middle) < 1e-6)).toBe(true);
    }
  });

  it('reads a box plot turned by its own horizontal prop the same way', () => {
    // `horizontal` on the box plot itself, in a chart that does not declare
    // it, turns the boxes just as the chart's does.
    const readings = readBoxes(createElement(
      VictoryChart,
      null,
      createElement(VictoryBoxPlot, { data: BOXES, boxWidth: 20, horizontal: true }),
    ));

    expect(readings.map(reading => reading.group)).toEqual(['A', 'B', 'C']);
    const parts = readings.flatMap(reading => Object.values(reading.outlines).map(across));
    expect(parts.every(part => Number.isFinite(part.left) && Number.isFinite(part.middle))).toBe(true);
  });

  it('starts on the box drawn lowest and reads up the chart', () => {
    const readings = readBoxes();

    expect(readings.map(reading => reading.group)).toEqual(['A', 'B', 'C']);
    // Screen y grows downward, so each next box sits higher up the page.
    const heights = readings.map(reading => across(reading.outlines.q2).middle);
    expect(heights[0]).toBeGreaterThan(heights[1]);
    expect(heights[1]).toBeGreaterThan(heights[2]);
  });
});

describe('victory error bar', () => {
  it('tags exactly one group of lines per sample', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryErrorBar, {
        data: [
          { x: 1, y: 2, errorY: 0.5 },
          { x: 2, y: 3, errorY: [0.4, 0.2] },
          { x: 3, y: 5, errorY: 0.3 },
        ],
      }),
    ));

    expect(layers[0].type).toBe(TraceType.ERROR_BAR);
    // One element per sample is the trace's contract; any other count and it
    // discards the highlight for the whole layer. Each is the `<g>` Victory
    // draws the sample's four lines in.
    const samples = Array.from(doc.querySelectorAll(layers[0].selectors as string));
    expect(samples.map(sample => [sample.tagName.toLowerCase(), sample.querySelectorAll('line').length]))
      .toEqual([['g', 4], ['g', 4], ['g', 4]]);
  });

  it('puts an asymmetric bound on the side victory drew it', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryErrorBar, {
        data: [
          { x: 1, y: 2, errorY: [0.4, 0.2] },
          { x: 2, y: 3, errorY: 0.3 },
          { x: 3, y: 5, errorY: 0.3 },
        ],
      }),
    ));

    const points = layers[0].data as ErrorBarPoint[];
    const [asymmetric, symmetric] = Array
      .from(doc.querySelectorAll(layers[0].selectors as string))
      .map(whiskerExtent);

    // Reading `errorY: [a, b]` as `[minus, plus]` instead of `[plus, minus]`
    // would swap yMin and yMax on every asymmetric sample and still satisfy
    // every count- and shape-based assertion, so the only test that can
    // falsify the mapping is one against the pixels Victory produced.
    // Two sample centres one data unit apart calibrate the y scale; screen y
    // grows downward, so the higher value sits at the smaller y.
    // `?? NaN` on the estimate for the same reason the bounds already have
    // it: the shape made `y` optional in #1047, and a missing one should fail
    // the comparison rather than quietly compare against `undefined`. Victory
    // error bars always draw an estimate, so this never fires here.
    const estimate = (at: number): number => points[at].y ?? Number.NaN;
    const pxPerUnit = (asymmetric.centre - symmetric.centre)
      / (estimate(1) - estimate(0));

    expect(asymmetric.centre - asymmetric.top)
      .toBeCloseTo(pxPerUnit * ((points[0].yMax ?? Number.NaN) - estimate(0)), 6);
    expect(asymmetric.bottom - asymmetric.centre)
      .toBeCloseTo(pxPerUnit * (estimate(0) - (points[0].yMin ?? Number.NaN)), 6);
  });

  it('outlines the whole interval at the estimate and at both bounds', () => {
    // The example page's first two samples.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryErrorBar, {
        data: [
          { x: 'Control', y: 4.2, errorY: 0.6 },
          { x: 'Low dose', y: 5.1, errorY: 0.9 },
        ],
      }),
    ));

    // What the reader is shown at each sample's lower bound, estimate and
    // upper bound, through the trace itself.
    const outlined = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const spans = [0, 1].map(sample => [0, 1, 2].map((section) => {
        trace.moveToIndex(section, sample);
        const { state } = trace;
        const element = state.empty || state.type !== 'trace' || state.highlight.empty
          ? null
          : state.highlight.elements;
        return verticalSpan(Array.isArray(element) ? element[0] : element);
      }));
      trace.dispose();
      return spans;
    });

    // Victory draws each sample as one group of lines, the whiskers on either
    // side of the estimate and a cap at each end, and every section of that
    // sample outlines all of it.
    const drawn = Array.from(doc.querySelectorAll('line[data-type^="cross-"]'))
      .filter((_, i) => i % 2 === 0)
      .map(cross => verticalSpan(cross.parentElement));
    expect(outlined).toEqual(drawn.map(span => [span, span, span]));
  });

  /** The top and bottom of every line an element is or holds. */
  function verticalSpan(element: Element | null): { top: number; bottom: number } {
    const lines = element?.tagName.toLowerCase() === 'line'
      ? [element]
      : Array.from(element?.querySelectorAll('line') ?? []);
    const ys = lines.flatMap(line => [Number(line.getAttribute('y1')), Number(line.getAttribute('y2'))]);
    return { top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  /**
   * The screen-space span of one sample's whisker, read off the four lines
   * Victory renders for it. Its `data-type` names ignore the y axis pointing
   * down — `border-bottom` is the upper cap — so the sides are taken by
   * geometry; both whiskers start at the estimate.
   */
  function whiskerExtent(sample: Element): { centre: number; top: number; bottom: number } {
    const cross = sample.querySelector('line[data-type^="cross-"]') as Element;
    const { top, bottom } = verticalSpan(sample);
    return { centre: Number(cross.getAttribute('y1')), top, bottom };
  }
});

describe('victory waterfall', () => {
  it('tags one bar per step', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryBar, {
        data: [
          { x: 'Open', y: 100, y0: 0 },
          { x: 'Sales', y: 160, y0: 100 },
          { x: 'Costs', y: 130, y0: 160 },
        ],
      }),
    ));

    expect(layers[0].type).toBe(TraceType.WATERFALL);
    expect(doc.querySelectorAll(layers[0].selectors as string)).toHaveLength(3);
  });
});

describe('victory histogram', () => {
  // The example page's observations with `bins={5}`. Victory bins them at the
  // thresholds d3 picks over the axis' nice extent, 2, 4, 6 and 8, rather
  // than at five equal widths of 1.8 from the smallest value to the largest.
  const VALUES = [1, 2, 2, 3, 3, 3, 4, 4, 5, 6, 6, 7, 8, 9, 9, 10].map(x => ({ x }));

  it('reads the bins victory draws', () => {
    const { layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryHistogram, { data: VALUES, bins: 5 }),
    ));

    expect(layers[0].type).toBe(TraceType.HISTOGRAM);
    expect((layers[0].data as HistogramPoint[]).map(bin => [bin.xMin, bin.xMax, bin.y]))
      .toEqual([[1, 2, 1], [2, 4, 5], [4, 6, 3], [6, 8, 3], [8, 10, 4]]);
  });

  it.each([
    ['a bin count', { bins: 5 }],
    ['no bins', {}],
    ['bin edges', { bins: [0, 3, 6, 10] }],
  ])('announces each bar at the height victory draws it, given %s', (_given, bins) => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryHistogram, { data: VALUES, ...bins }),
    ));

    // Every bar is drawn as tall as its count, so one scale fits them all.
    const counts = (layers[0].data as HistogramPoint[]).map(bin => Number(bin.y));
    const bars = Array.from(doc.querySelectorAll(layers[0].selectors as string));
    expect(bars).toHaveLength(counts.length);
    const perCount = barHeight(bars[0]) / counts[0];
    expect(bars.map(bar => barHeight(bar) / perCount)).toEqual(counts.map(count => expect.closeTo(count, 6)));
  });

  /** The height of a Victory bar `<path>`, from the extremes of its own `d`. */
  function barHeight(bar: Element): number {
    const ys = Array.from((bar.getAttribute('d') ?? '').matchAll(/[\s,](-?[\d.]+)\s*(?:[a-z]|$)/gi))
      .map(match => Number.parseFloat(match[1]))
      .filter(y => Number.isFinite(y));
    return Math.max(...ys) - Math.min(...ys);
  }
});

describe('victory polar area', () => {
  it('tags the wedges and never the polar axis', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { polar: true },
      createElement(VictoryPolarAxis, { key: 'axis' }),
      createElement(VictoryBar, { key: 'bar', data: [{ x: 1, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 5 }] }),
    ));

    expect(layers[0].type).toBe(TraceType.POLAR_AREA);
    const [wedges] = resolveSeries(doc, layers[0]);
    expect(wedges).toHaveLength(3);
    // The axis is a presentation path too; the origin translate is what tells
    // a mark from it.
    expect(wedges.every(wedge => wedge.hasAttribute('transform'))).toBe(true);
  });

  it.each([
    { what: 'as Victory draws it by default, counterclockwise from 3 o\'clock', chart: {} },
    { what: 'drawn clockwise from 12 o\'clock', chart: { startAngle: 90, endAngle: -270 } },
  ])('pans each wedge where it is drawn, and Right moves clockwise round them, $what', ({ chart }) => {
    const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { polar: true, ...chart },
      createElement(VictoryPolarAxis, { key: 'axis' }),
      createElement(VictoryBar, { key: 'bar', data: compass.map((x, i) => ({ x, y: 10 + i })) }),
    ));
    // Where each wedge is drawn: the middle of its arc, in degrees clockwise
    // from 12 o'clock about the centre it is translated to.
    const [wedges] = resolveSeries(doc, layers[0]);
    const drawnAt = new Map(compass.map((name, i) => [name, wedgeClockAngle(wedges[i])]));

    const walk = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const read = compass.map((_, col) => {
        trace.moveToIndex(0, col);
        const { state } = trace;
        if (state.empty || state.type !== 'trace')
          throw new Error('Expected a populated trace state');
        const { x, cols } = state.audio.panning;
        return { name: String(state.text.main.value), pan: (x / (cols - 1)) * 2 - 1 };
      });
      trace.dispose();
      return read;
    });

    for (const { name, pan } of walk)
      expect(pan).toBeCloseTo(Math.sin((drawnAt.get(name) as number) * Math.PI / 180), 6);
    // Each step on is the next wedge clockwise, a turn's share round.
    const angles = walk.map(({ name }) => drawnAt.get(name) as number);
    for (let i = 1; i < angles.length; i++)
      expect((angles[i] - angles[i - 1] + 360) % 360).toBeCloseTo(45, 6);
  });

  /** Degrees clockwise from 12 o'clock of the middle of a Victory wedge's arc. */
  function wedgeClockAngle(wedge: Element): number {
    // `M x0,y0 A rx,ry,rotation,large,sweep,x1,y1 L 0,0 z`, about the origin.
    const n = Array.from((wedge.getAttribute('d') ?? '').matchAll(/-?[\d.]+(?:e[-+]?\d+)?/gi), m => Number(m[0]));
    const clock = (x: number, y: number): number => ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    const [from, to] = [clock(n[0], n[1]), clock(n[7], n[8])];
    const middle = (from + to) / 2;
    return Math.abs(from - to) > 180 ? (middle + 180) % 360 : middle;
  }
});

describe('victory scatters drawn as one cloud', () => {
  /** Where Victory drew a marker: the centre the tagger stamps on it. */
  const centre = (mark: Element): [number, number] =>
    [Number(mark.getAttribute('cx')), Number(mark.getAttribute('cy'))];
  const rank = (values: number[]): number[] =>
    values.map(value => [...values].sort((a, b) => a - b).indexOf(value));

  it('tags the marks of every series for one layer, in the order of its points', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { domain: { x: [0, 6], y: [0, 6] } },
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: [{ x: 1, y: 2 }, { x: 3, y: 5 }] }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: [{ x: 2, y: 1 }, { x: 5, y: 3 }, { x: 4, y: 4 }] }),
    ));

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
    const points = layers[0].data as { x: number; y: number; zGroup?: string }[];
    expect(points.map(point => point.zGroup)).toEqual(['Bay', 'Bay', 'Cape', 'Cape', 'Cape']);
    const marks = Array.from(doc.querySelectorAll(layers[0].selectors as string));
    expect(marks).toHaveLength(5);
    // The n-th mark is drawn where the n-th point is: further right for a
    // larger x, further up the page for a larger y.
    expect(rank(marks.map(mark => centre(mark)[0]))).toEqual(rank(points.map(point => point.x)));
    expect(rank(marks.map(mark => centre(mark)[1]))).toEqual(rank(points.map(point => -point.y)));
  });

  it('tags the marks of scatters inside a VictoryGroup the same way', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { domain: { x: [0, 6], y: [0, 6] } },
      createElement(
        VictoryGroup,
        null,
        createElement(VictoryScatter, { key: 'a', name: 'Bay', data: [{ x: 1, y: 2 }, { x: 3, y: 5 }] }),
        createElement(VictoryScatter, { key: 'b', name: 'Cape', data: [{ x: 2, y: 1 }] }),
      ),
    ));

    expect(layers).toHaveLength(1);
    const points = layers[0].data as { x: number; y: number }[];
    const marks = Array.from(doc.querySelectorAll(layers[0].selectors as string));
    expect(marks).toHaveLength(3);
    expect(rank(marks.map(mark => centre(mark)[0]))).toEqual(rank(points.map(point => point.x)));
  });

  it('sizes a bubble chart\'s marks by the field read as z', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryScatter, {
        bubbleProperty: 'amount',
        maxBubbleSize: 20,
        minBubbleSize: 3,
        data: [{ x: 1, y: 2, amount: 10 }, { x: 2, y: 3, amount: 40 }, { x: 3, y: 1, amount: 20 }],
      }),
    ));

    expect((layers[0].data as { z?: number }[]).map(point => point.z)).toEqual([10, 40, 20]);
    expect(layers[0].axes?.z).toEqual({ label: 'amount' });
    // A circle's path is two arcs of its radius: the larger the amount, the
    // wider the mark.
    const widths = Array.from(doc.querySelectorAll(layers[0].selectors as string), mark =>
      Number(/a\s*(-?[\d.]+)/i.exec(mark.getAttribute('d') ?? '')?.[1]));
    expect(widths).toHaveLength(3);
    expect(widths[1]).toBeGreaterThan(widths[2]);
    expect(widths[2]).toBeGreaterThan(widths[0]);
  });
});

describe('victory dot plot', () => {
  it('tags one mark per category', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { domainPadding: 20 },
      createElement(VictoryScatter, {
        data: [{ x: 'Denmark', y: 7.6 }, { x: 'Finland', y: 7.8 }, { x: 'Iceland', y: 7.5 }],
      }),
    ));

    expect(layers[0].type).toBe(TraceType.DOT);
    expect(doc.querySelectorAll(layers[0].selectors as string)).toHaveLength(3);
    // The category names survive: read as a bivariate scatter every x would
    // have coerced to NaN.
    expect(layers[0].data).toEqual([
      { x: 'Denmark', y: 7.6 },
      { x: 'Finland', y: 7.8 },
      { x: 'Iceland', y: 7.5 },
    ]);
  });
});

describe('victory stacked bar', () => {
  it('outlines the segment of the series being read', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(
        VictoryStack,
        null,
        createElement(VictoryBar, {
          key: 'a',
          name: 'Product A',
          data: [{ x: 'Q1', y: 2400 }, { x: 'Q2', y: 3100 }],
        }),
        createElement(VictoryBar, {
          key: 'b',
          name: 'Product B',
          data: [{ x: 'Q1', y: 1800 }, { x: 'Q2', y: 2700 }],
        }),
      ),
    ));

    expect(layers[0].type).toBe(TraceType.STACKED);

    // The segment the reader is shown at each series and quarter, through the
    // trace itself. `VictoryStack` paints its last child first, so Product B's
    // bars come before Product A's in the DOM, while Product A is the first
    // series and the bottom segment of every bar.
    const outlined = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const segments = [0, 1].map(series => [0, 1].map((quarter) => {
        trace.moveToIndex(series, quarter);
        const { state } = trace;
        const element = state.empty || state.type !== 'trace' || state.highlight.empty
          ? null
          : state.highlight.elements;
        return Array.isArray(element) ? element[0] : element;
      }));
      trace.dispose();
      return segments.map(row => row.map(element => barExtent(element)));
    });

    for (const quarter of [0, 1]) {
      const [productA, productB] = [outlined[0][quarter], outlined[1][quarter]];
      // Screen y grows downward: the first series sits below the second.
      expect(productA.bottom).toBeGreaterThan(productB.bottom);
      // And each outline is as tall as its own series' value.
      const [a, b] = [[2400, 1800], [3100, 2700]][quarter];
      expect(productA.height / productB.height).toBeCloseTo(a / b, 2);
    }
  });

  it('outlines the segment of the series being read on a horizontal stack', () => {
    // `swapSeries` turns each point round for the horizontal payload, after
    // the tagging, and Victory paints the series back to front either way.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { horizontal: true },
      createElement(
        VictoryStack,
        null,
        createElement(VictoryBar, {
          key: 'a',
          name: 'Product A',
          data: [{ x: 'Q1', y: 2400 }, { x: 'Q2', y: 3100 }],
        }),
        createElement(VictoryBar, {
          key: 'b',
          name: 'Product B',
          data: [{ x: 'Q1', y: 1800 }, { x: 'Q2', y: 2700 }],
        }),
      ),
    ));

    const outlined = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const segments = [0, 1].map(series => [0, 1].map((quarter) => {
        trace.moveToIndex(series, quarter);
        const { state } = trace;
        const element = state.empty || state.type !== 'trace' || state.highlight.empty
          ? null
          : state.highlight.elements;
        return barSpanX(Array.isArray(element) ? element[0] : element);
      }));
      trace.dispose();
      return segments;
    });

    for (const quarter of [0, 1]) {
      const [productA, productB] = [outlined[0][quarter], outlined[1][quarter]];
      // The first series runs out from the axis, the second on from its end.
      expect(productA.right).toBeCloseTo(productB.left, 6);
      const [a, b] = [[2400, 1800], [3100, 2700]][quarter];
      expect(productA.width / productB.width).toBeCloseTo(a / b, 2);
    }
  });

  /** A stack of Product A over every quarter and Product B over the ones given. */
  function quarters(
    productB: { x: string; y: number }[],
    chart: Record<string, unknown> | null = null,
    bars: Record<string, unknown> = {},
  ): ReactElement {
    return createElement(
      VictoryChart,
      chart,
      createElement(
        VictoryStack,
        null,
        createElement(VictoryBar, {
          key: 'a',
          name: 'Product A',
          data: [{ x: 'Q1', y: 2400 }, { x: 'Q2', y: 3100 }, { x: 'Q3', y: 2200 }],
          ...bars,
        }),
        createElement(VictoryBar, { key: 'b', name: 'Product B', data: productB, ...bars }),
      ),
    );
  }

  /** What the text service announces for a state. */
  function announce(state: TraceState): string {
    const text = new TextService({ notify: jest.fn() } as unknown as NotificationService);
    const listener = jest.fn();
    const disposable = text.onChange(listener);
    text.update(state);
    disposable.dispose();
    return (listener.mock.calls[0][0] as { value: string }).value;
  }

  it('outlines the segment being read on a stack whose series miss a category', () => {
    // Product B has no Q2. `VictoryStack` fills it in with a bar of no
    // height, so B is drawn with three bars for its two points, and its
    // second point, Q3, is its third bar.
    const { doc, layers } = renderAndTag(quarters([{ x: 'Q1', y: 1800 }, { x: 'Q3', y: 1700 }]));

    expect(doc.querySelectorAll('path[role="presentation"]')).toHaveLength(6);
    expect(layers[0].type).toBe(TraceType.STACKED);
    const [aQ1, aQ2, aQ3, bQ1, bQ3] = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const read = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]].map(([series, point]) => {
        trace.moveToIndex(series, point);
        const { state } = trace;
        const element = state.empty || state.type !== 'trace' || state.highlight.empty
          ? null
          : state.highlight.elements;
        const bar = Array.isArray(element) ? element[0] : element;
        return { ...barExtent(bar), ...barSpanX(bar) };
      });
      trace.dispose();
      return read;
    });

    // B's Q3 stands on A's Q3, in its column, as tall as its own value.
    expect(bQ3.left).toBeCloseTo(aQ3.left, 6);
    expect(bQ3.bottom).toBeCloseTo(aQ3.bottom - aQ3.height, 6);
    expect(bQ3.height / aQ3.height).toBeCloseTo(1700 / 2200, 2);
    expect(bQ1.height / aQ1.height).toBeCloseTo(1800 / 2400, 2);
    expect(aQ2.height / aQ1.height).toBeCloseTo(3100 / 2400, 2);
  });

  it('outlines the segment being read on a horizontal stack whose series miss a category', () => {
    const { doc, layers } = renderAndTag(quarters([{ x: 'Q1', y: 1800 }, { x: 'Q3', y: 1700 }], { horizontal: true }));
    const grid = layers[0].selectors as (string | null)[][];

    // B's Q2 is a gap, turned round with the rest of its series.
    expect((layers[0].data as SegmentedPoint[][])[1]).toEqual([
      { x: 1800, y: 'Q1', z: 'Product B' },
      { x: Number.NaN, y: 'Q2', z: 'Product B' },
      { x: 1700, y: 'Q3', z: 'Product B' },
    ]);
    expect(grid[1][1]).toBeNull();
    // B's Q3 runs on from the end of A's Q3, in its row, as long as its value.
    const [aQ3, bQ3] = [grid[0][2], grid[1][2]].map(selector => doc.querySelector(selector as string));
    expect(barSpanX(bQ3).left).toBeCloseTo(barSpanX(aQ3).right, 6);
    expect(barExtent(bQ3).bottom).toBeCloseTo(barExtent(aQ3).bottom, 6);
    expect(barSpanX(bQ3).width / barSpanX(aQ3).width).toBeCloseTo(1700 / 2200, 2);
  });

  it('outlines no bar for a point Victory draws none for, and the rest where they are', () => {
    // Product B lists Q3 before Q1. `VictoryStack` walks each series along
    // the axis in step, so it draws B's Q3 and passes over its Q1.
    const { doc, layers } = renderAndTag(quarters([{ x: 'Q3', y: 1700 }, { x: 'Q1', y: 1800 }]));
    const grid = layers[0].selectors as (string | null)[][];

    // Read by quarter: B's Q1, which Victory passes over, its missing Q2, and its Q3.
    expect((layers[0].data as SegmentedPoint[][])[1].map(point => point.y)).toEqual([1800, Number.NaN, 1700]);
    expect(grid[1].slice(0, 2)).toEqual([null, null]);
    const [bQ3] = Array.from(doc.querySelectorAll(grid[1][2] as string));
    const [aQ3] = Array.from(doc.querySelectorAll(grid[0][2] as string));
    expect(barSpanX(bQ3).left).toBeCloseTo(barSpanX(aQ3).left, 6);
    expect(barExtent(bQ3).bottom).toBeCloseTo(barExtent(aQ3).bottom - barExtent(aQ3).height, 6);
  });

  it.each([
    // The keys that move along the stack: Up and Down on a vertical one, and
    // Right and Left on one drawn on its side, whose categories Up and Down
    // walk instead.
    { what: 'vertical', chart: null, along: 'UPWARD', back: 'DOWNWARD' },
    { what: 'horizontal', chart: { horizontal: true }, along: 'FORWARD', back: 'BACKWARD' },
  ] as const)('keeps the move along a $what stack whose series miss one in the category being read', ({ chart, along, back }) => {
    // Product B has no Q2. Up from Product A at Q2 reached B's next point,
    // Q3, and the outline went to the Q3 column with it. A horizontal stack
    // is padded before its points are turned round, gaps and all.
    const { doc, layers } = renderAndTag(quarters([{ x: 'Q1', y: 1800 }, { x: 'Q3', y: 1700 }], chart));

    const [up, down, sum] = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      const read = (): { quarter: string; value: number; series: string; outlined: boolean } => {
        const { state } = trace;
        if (state.empty || state.type !== 'trace')
          throw new Error('Expected a populated trace state');
        return {
          quarter: String(state.text.main.value),
          value: Number(state.text.cross?.value),
          series: String(state.text.z?.value),
          outlined: !state.highlight.empty && (state.highlight.elements as Element).getAttribute('d') !== null,
        };
      };
      trace.moveToIndex(0, 1);
      trace.moveOnce(along);
      const onB = read();
      trace.moveOnce(back);
      const onA = read();
      trace.moveOnce(along);
      trace.moveOnce(along);
      const total = read();
      trace.dispose();
      return [onB, onA, total];
    });

    // A gap, which the text service reads as missing, with nothing outlined.
    expect(up).toEqual({ quarter: 'Q2', value: Number.NaN, series: 'Product B', outlined: false });
    expect(down).toEqual(expect.objectContaining({ quarter: 'Q2', value: 3100, series: 'Product A', outlined: true }));
    // The quarter's total counts the bars it has, not B's Q3.
    expect(sum).toEqual(expect.objectContaining({ quarter: 'Q2', value: 3100 }));
  });

  it('names a series that has no name the same at a gap as at its bars', () => {
    // Unnamed series are numbered. Product B, the second, has no Q1, so its
    // first point is a gap, and the extremes name a series by its first point.
    const { doc, layers } = renderAndTag(quarters([{ x: 'Q2', y: 2700 }, { x: 'Q3', y: 1700 }], null, { name: undefined }));

    const read = withPageDocument(doc.body, () => {
      const trace = TraceFactory.create(layers[0]);
      trace.moveToIndex(1, 0);
      const gap = announce(trace.state);
      trace.moveToIndex(1, 1);
      const bar = announce(trace.state);
      const extremes = (trace.getExtremaTargets?.() ?? []).map(target => target.label);
      trace.dispose();
      return { gap, bar, extremes };
    });

    expect({ names: (layers[0].data as SegmentedPoint[][])[1].map(point => point.z), ...read }).toEqual({
      names: ['Series 2', 'Series 2', 'Series 2'],
      gap: 'X is Q1, Y is missing, Series is Series 2',
      bar: 'X is Q2, Y is 2700, Series is Series 2',
      extremes: ['Max Series: \'Series 2\' at Q2', 'Min Series: \'Series 2\' at Q3'],
    });
  });

  it.each([
    { what: 'numbers', at: [1, 2, 3] },
    { what: 'times', at: [0, 3, 6].map(month => new Date(Date.UTC(2024, month, 1))) },
  ])('reads a stack over $what whose series miss some in the order Victory draws them', ({ at }) => {
    // Product A has no second category and Product B no first, so the
    // categories first appear first, third, second. Victory places numbers
    // and times along the axis by value.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(
        VictoryStack,
        null,
        createElement(VictoryBar, { key: 'a', name: 'Product A', data: [{ x: at[0], y: 2400 }, { x: at[2], y: 2200 }] }),
        createElement(VictoryBar, { key: 'b', name: 'Product B', data: [{ x: at[1], y: 2700 }, { x: at[2], y: 1700 }] }),
      ),
    ));
    const data = layers[0].data as SegmentedPoint[][];
    const grid = layers[0].selectors as (string | null)[][];

    // A time is carried as its instant, under a date format on the axis.
    const placed = at.map(value => (value instanceof Date ? value.getTime() : value));
    expect(data.map(row => row.map(point => point.x))).toEqual([placed, placed]);
    expect(data.map(row => row.map(point => point.y))).toEqual([[2400, Number.NaN, 2200], [Number.NaN, 2700, 1700]]);
    expect(grid.map(row => row.map(cell => cell !== null))).toEqual([[true, false, true], [false, true, true]]);
    // B's second stands on the axis between A's first and its own third,
    // which stands on A's.
    const [aFirst, aThird, bSecond, bThird] = [grid[0][0], grid[0][2], grid[1][1], grid[1][2]]
      .map(selector => doc.querySelector(selector as string));
    expect(barExtent(bSecond).bottom).toBeCloseTo(barExtent(aFirst).bottom, 6);
    expect(barSpanX(aFirst).right).toBeLessThan(barSpanX(bSecond).left);
    expect(barSpanX(bSecond).right).toBeLessThan(barSpanX(bThird).left);
    expect(barExtent(bThird).bottom).toBeCloseTo(barExtent(aThird).bottom - barExtent(aThird).height, 6);
    expect(barExtent(bSecond).height / barExtent(bThird).height).toBeCloseTo(2700 / 1700, 2);
  });

  it('reads a full stack exactly as its series list their points', () => {
    const productB = [{ x: 'Q1', y: 1800 }, { x: 'Q2', y: 2700 }, { x: 'Q3', y: 1700 }];
    const { layers } = renderAndTag(quarters(productB));

    expect(layers[0].data).toEqual([
      [{ x: 'Q1', y: 2400, z: 'Product A' }, { x: 'Q2', y: 3100, z: 'Product A' }, { x: 'Q3', y: 2200, z: 'Product A' }],
      productB.map(point => ({ ...point, z: 'Product B' })),
    ]);
    expect((layers[0].selectors as string[][]).map(row => row.map(selector => selector.replace(/.*-segment-/, '')))).toEqual([
      ['0-0]', '0-1]', '0-2]'],
      ['1-0]', '1-1]', '1-2]'],
    ]);
  });

  it('outlines nothing on a stack whose axis orders the categories otherwise, rather than other bars', () => {
    // The chart lists the quarters backwards. Victory then draws each series'
    // points out of step with the axis, and no bar stands where the points
    // say it would.
    const { layers } = renderAndTag(quarters(
      [{ x: 'Q1', y: 1800 }, { x: 'Q3', y: 1700 }],
      { categories: { x: ['Q3', 'Q2', 'Q1'] } },
    ));

    expect(layers[0].type).toBe(TraceType.STACKED);
    expect(layers[0].selectors).toBeUndefined();
  });

  it.each([
    { what: 'every quarter', productB: [{ x: 'Q1', y: 1800 }, { x: 'Q2', y: 2700 }, { x: 'Q3', y: 1700 }] },
    { what: 'a quarter missing', productB: [{ x: 'Q1', y: 1800 }, { x: 'Q3', y: 1700 }] },
  ])('outlines each segment of a stack drawn with rounded corners, Product B over $what', ({ productB }) => {
    // Victory rounds a corner with an arc between the points it moves and
    // draws to, which still span the whole bar.
    const { doc, layers } = renderAndTag(quarters(productB, null, { cornerRadius: { top: 6 } }));
    const grid = layers[0].selectors as (string | null)[][];

    const bQ3 = doc.querySelector(grid[1][2] as string);
    const aQ3 = doc.querySelector(grid[0][2] as string);
    expect(barSpanX(bQ3).left).toBeCloseTo(barSpanX(aQ3).left, 6);
    expect(barExtent(bQ3).bottom).toBeCloseTo(barExtent(aQ3).bottom - barExtent(aQ3).height, 6);
    expect(barExtent(bQ3).height / barExtent(aQ3).height).toBeCloseTo(1700 / 2200, 2);
  });

  /** Product A over Q1 to Q3, as `quarters` has it. */
  const productA = createElement(VictoryBar, {
    key: 'a',
    name: 'Product A',
    data: [{ x: 'Q1', y: 2400 }, { x: 'Q2', y: 3100 }, { x: 'Q3', y: 2200 }],
  });
  const noPoints = createElement(VictoryBar, { key: 'b', name: 'Product B', data: [] });

  it.each([
    { what: 'after it', children: [productA, noPoints] },
    { what: 'before it', children: [noPoints, productA] },
  ])('outlines Product A on its own bars beside a series with no points $what', ({ children }) => {
    // Victory gathers no data from a child with none, gives each later child
    // the data of the one after it and the last its own sample data, three
    // slivers drawn ahead of Product A's bars. The first three bars were
    // taken for Product A's.
    const { doc, layers } = renderAndTag(createElement(VictoryChart, null, createElement(VictoryStack, null, ...children)));
    const grid = layers[0].selectors as (string | null)[][];

    expect(doc.querySelectorAll('path[role="presentation"]')).toHaveLength(6);
    expect(grid).toHaveLength(1);
    const [q1, q2, q3] = grid[0].map(selector => barExtent(doc.querySelector(selector as string)));
    // Each outline stands on the axis, as tall as Product A's own value.
    expect(q2.height).toBeGreaterThan(100);
    expect(q1.bottom).toBeCloseTo(q2.bottom, 6);
    expect(q1.height / q2.height).toBeCloseTo(2400 / 3100, 2);
    expect(q3.height / q2.height).toBeCloseTo(2200 / 3100, 2);
  });

  it('outlines each series on its own bars on either side of a series with no points', () => {
    // Victory draws Product C's data in the empty child's place and its
    // sample data in Product C's, so the first six bars were the slivers and
    // Product C's, taken for Product C's and Product A's.
    const productC = createElement(VictoryBar, {
      key: 'c',
      name: 'Product C',
      data: [{ x: 'Q1', y: 1000 }, { x: 'Q2', y: 900 }, { x: 'Q3', y: 800 }],
    });
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryStack, null, productA, noPoints, productC),
    ));
    const grid = layers[0].selectors as (string | null)[][];

    const [aQ1, cQ1] = [grid[0][0], grid[1][0]].map(selector => barExtent(doc.querySelector(selector as string)));
    // Product C stands on Product A, each as tall as its own value.
    expect(cQ1.bottom).toBeCloseTo(aQ1.bottom - aQ1.height, 6);
    expect(cQ1.height / aQ1.height).toBeCloseTo(1000 / 2400, 2);
  });

  it('leaves the bars a series with no points draws to no later layer', () => {
    // The stack took the slivers, and the dots after it Product A's bars.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryStack, { key: 'stack' }, productA, noPoints),
      createElement(VictoryScatter, { key: 'dots', data: [{ x: 'Q1', y: 500 }, { x: 'Q2', y: 600 }, { x: 'Q3', y: 700 }] }),
    ));
    const stackGroup = doc.querySelector('svg > g') as Element;

    const dots = Array.from(doc.querySelectorAll(layers[1].selectors as string));

    expect(dots).toHaveLength(3);
    expect(dots.filter(dot => stackGroup.contains(dot))).toEqual([]);
  });

  it('outlines Product A on its own bars beside a series with no points after a layer of its own', () => {
    // The bars before the stack are claimed by their own layer first.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryBar, { key: 'bars', data: [{ x: 'Q1', y: 500 }, { x: 'Q2', y: 600 }, { x: 'Q3', y: 700 }] }),
      createElement(VictoryStack, { key: 'stack' }, productA, noPoints),
    ));
    const grid = layers[1].selectors as (string | null)[][];

    const [q1, q2] = grid[0].map(selector => barExtent(doc.querySelector(selector as string)));
    expect(q2.height).toBeGreaterThan(100);
    expect(q1.height / q2.height).toBeCloseTo(2400 / 3100, 2);
  });

  it('outlines Product A on its own bars beside a series with no points on a horizontal stack', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { horizontal: true },
      createElement(VictoryStack, null, productA, noPoints),
    ));
    const grid = layers[0].selectors as (string | null)[][];

    const [q1, q2, q3] = grid[0].map(selector => barSpanX(doc.querySelector(selector as string)));
    // Each outline runs out from the axis, as long as Product A's own value.
    expect(q2.width).toBeGreaterThan(100);
    expect(q1.left).toBeCloseTo(q2.left, 6);
    expect(q1.width / q2.width).toBeCloseTo(2400 / 3100, 2);
    expect(q3.width / q2.width).toBeCloseTo(2200 / 3100, 2);
  });

  const label = createElement(VictoryLabel, { key: 'label', text: 'Revenue' });
  const seriesB = createElement(VictoryBar, {
    key: 'b',
    name: 'Product B',
    data: [{ x: 'Q1', y: 1800 }, { x: 'Q2', y: 2700 }, { x: 'Q3', y: 1700 }],
  });

  it('outlines a series on the bars its data is drawn in after a child that draws no marks', () => {
    // Victory hands the stack's i-th child the i-th set of data, counting
    // every child: the label takes Product A's, which is drawn nowhere,
    // Product A draws Product B's, and Product B the default data's slivers.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryStack, null, label, productA, seriesB),
    ));
    const grid = layers[0].selectors as (string | null)[][];

    expect(grid[0]).toEqual([null, null, null]);
    const [q1, q2] = grid[1].map(selector => barExtent(doc.querySelector(selector as string)));
    expect(q2.height).toBeGreaterThan(50);
    expect(q1.height / q2.height).toBeCloseTo(1800 / 2700, 2);
  });

  it('outlines nothing for a series whose data a child that draws no marks takes', () => {
    // The label takes Product B's data, and Product A keeps its own.
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryStack, null, productA, label, seriesB),
    ));
    const grid = layers[0].selectors as (string | null)[][];

    expect(grid[1]).toEqual([null, null, null]);
    const [q1, q2] = grid[0].map(selector => barExtent(doc.querySelector(selector as string)));
    expect(q1.bottom).toBeCloseTo(q2.bottom, 6);
    expect(q1.height / q2.height).toBeCloseTo(2400 / 3100, 2);
  });

  it('reads a child given no data as the series of VictoryBar\'s default data, outlined in its own place', () => {
    // React gives it the default, (1, 1) to (4, 4), before Victory gathers it,
    // so it shifts nothing.
    const numbered = createElement(VictoryBar, {
      key: 'a',
      name: 'Product A',
      data: [{ x: 1, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 1 }, { x: 4, y: 2 }],
    });
    const defaulted = createElement(VictoryBar, { key: 'b', name: 'Product B' });
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(VictoryStack, null, numbered, defaulted),
    ));
    const grid = layers[0].selectors as (string | null)[][];

    expect((layers[0].data as SegmentedPoint[][])[1].map(point => point.y)).toEqual([1, 2, 3, 4]);
    // Product B's bar at 2 stands on Product A's, as tall as its own value.
    const [a2, b2] = [grid[0][1], grid[1][1]].map(selector => barExtent(doc.querySelector(selector as string)));
    expect(b2.bottom).toBeCloseTo(a2.bottom - a2.height, 6);
    expect(b2.height / a2.height).toBeCloseTo(2 / 3, 2);
  });

  /** The left and right edges of a horizontal Victory bar, and its width. */
  function barSpanX(bar: Element | null): { left: number; right: number; width: number } {
    const xs = Array.from((bar?.getAttribute('d') ?? '').matchAll(/[ML]\s*(-?[\d.]+),/g))
      .map(match => Number.parseFloat(match[1]));
    return { left: Math.min(...xs), right: Math.max(...xs), width: Math.max(...xs) - Math.min(...xs) };
  }

  /** The bottom and the height of a Victory bar `<path>`, from its own `d`. */
  function barExtent(bar: Element | null): { bottom: number; height: number } {
    const ys = Array.from((bar?.getAttribute('d') ?? '').matchAll(/[\s,](-?[\d.]+)\s*(?:[a-z]|$)/gi))
      .map(match => Number.parseFloat(match[1]))
      .filter(y => Number.isFinite(y));
    return { bottom: Math.max(...ys), height: Math.max(...ys) - Math.min(...ys) };
  }
});

describe('victory diverging bar', () => {
  it('lists the sides in the order the bars are painted', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(
        VictoryStack,
        null,
        createElement(VictoryBar, {
          key: 'men',
          name: 'Men',
          data: [{ x: '0-14', y: -1200 }, { x: '15-29', y: -1150 }],
        }),
        createElement(VictoryBar, {
          key: 'women',
          name: 'Women',
          data: [{ x: '0-14', y: 1140 }, { x: '15-29', y: 1100 }],
        }),
      ),
    ));

    expect(layers[0].type).toBe(TraceType.DIVERGING);

    const bars = Array.from(doc.querySelectorAll(layers[0].selectors as string));
    expect(bars).toHaveLength(4);

    // `SegmentedTrace` splits one flat selector's result across the sides in
    // payload order, and the DOM answers it in document order — so the side
    // the payload lists first has to be the side Victory painted first.
    // `VictoryStack` paints its children back to front, which makes that the
    // last-declared one: Women, drawn above the baseline.
    const [first, second] = layers[0].data as { y: number }[][];
    expect(first[0].y).toBeGreaterThan(0);
    expect(second[0].y).toBeLessThan(0);
    expect(barCenterY(bars[0])).toBeLessThan(barCenterY(bars[2]));
  });

  /** The vertical midpoint of a Victory bar `<path>`; smaller is higher up. */
  function barCenterY(bar: Element): number {
    const ys = Array.from((bar.getAttribute('d') ?? '').matchAll(/[\s,](-?[\d.]+)\s*(?:[a-z]|$)/gi))
      .map(match => Number.parseFloat(match[1]))
      .filter(y => Number.isFinite(y));
    return (Math.min(...ys) + Math.max(...ys)) / 2;
  }
});

describe('victory dodged bar', () => {
  it('lists the series in the order the bars are painted', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(
        VictoryGroup,
        { offset: 20 },
        createElement(VictoryBar, {
          key: 'low',
          name: 'Low',
          data: [{ x: 'a', y: 1 }, { x: 'b', y: 2 }],
        }),
        createElement(VictoryBar, {
          key: 'high',
          name: 'High',
          data: [{ x: 'a', y: 30 }, { x: 'b', y: 40 }],
        }),
      ),
    ));

    expect(layers[0].type).toBe(TraceType.DODGED);

    const bars = Array.from(doc.querySelectorAll(layers[0].selectors as string));
    expect(bars).toHaveLength(4);

    // `SegmentedTrace` splits one flat selector's result across the series in
    // payload order, and the DOM answers it in document order. Unlike
    // `VictoryStack`, a group paints its children as declared, so the payload
    // is left in declaration order — this is the assertion that fails if that
    // ever stops being true. A short bar for each of the first two marks and a
    // tall one for each of the last two is the group having been read
    // series-major.
    expect(barHeight(bars[0])).toBeLessThan(barHeight(bars[2]));
    expect(barHeight(bars[1])).toBeLessThan(barHeight(bars[3]));
  });

  it('leaves the polar axis out of a coxcomb group', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      { polar: true },
      createElement(VictoryPolarAxis, { key: 'axis' }),
      createElement(
        VictoryGroup,
        { key: 'group' },
        createElement(VictoryBar, { key: 'a', name: 'S1', data: [{ x: 'a', y: 1 }, { x: 'b', y: 2 }] }),
        createElement(VictoryBar, { key: 'b', name: 'S2', data: [{ x: 'a', y: 3 }, { x: 'b', y: 4 }] }),
      ),
    ));

    // Read as one dodged layer, the flat selector would take the first four
    // presentation paths in document order -- and the polar axis is the first
    // of them, so every wedge would be highlighted one place along and the
    // last one never at all. Each ring is its own polar-area layer instead,
    // which is the only tagging that knows to skip the axis.
    expect(layers.map(layer => layer.type))
      .toEqual([TraceType.POLAR_AREA, TraceType.POLAR_AREA]);
    for (const layer of layers) {
      const [wedges] = resolveSeries(doc, layer);
      expect(wedges).toHaveLength(2);
      expect(wedges.every(wedge => wedge.hasAttribute('transform'))).toBe(true);
    }
  });

  it('reads a group of lines as one layer each', () => {
    const { doc, layers } = renderAndTag(createElement(
      VictoryChart,
      null,
      createElement(
        VictoryGroup,
        null,
        createElement(VictoryLine, { key: 'a', data: [{ x: 1, y: 2 }, { x: 2, y: 3 }] }),
        createElement(VictoryLine, { key: 'b', data: [{ x: 1, y: 4 }, { x: 2, y: 5 }] }),
      ),
    ));

    expect(layers.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.LINE]);
    // Each line is its own `<path>`, and the two must not resolve to the same
    // one -- the tagger claims as it goes, so a second layer finding nothing
    // would come back undefined rather than wrong.
    const paths = layers.map(layer => doc.querySelectorAll((layer.selectors as string[])[0]));
    expect(paths.map(found => found.length)).toEqual([1, 1]);
    expect(paths[0][0]).not.toBe(paths[1][0]);
  });

  /** The height of a Victory bar `<path>`, from the extremes of its own `d`. */
  function barHeight(bar: Element): number {
    const ys = Array.from((bar.getAttribute('d') ?? '').matchAll(/[\s,](-?[\d.]+)\s*(?:[a-z]|$)/gi))
      .map(match => Number.parseFloat(match[1]))
      .filter(y => Number.isFinite(y));
    return Math.max(...ys) - Math.min(...ys);
  }
});
