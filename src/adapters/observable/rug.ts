/**
 * Reads the marks that place observations along one axis and say nothing else:
 * `tickX` and `tickY` without a category, `dotX` and `dotY`, a dodged
 * beeswarm, and a `ruleX` or `ruleY` of positions.
 */

import type { RugPoint } from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import { Orientation, TraceType } from '@type/grammar';
import { axisConfig } from './context';
import { attributeNumber, dotCentre } from './geometry';
import { isContinuous, toNumber, valueAtPixel } from './scales';
import { stampSeries } from './selectors';

/**
 * Reads dots along the only axis the chart has.
 *
 * Where a dodge has moved the dots apart, the other coordinate is the room
 * they needed and not a value, and no axis is drawn for it.
 *
 * @param facet   - The mark's dots within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the chart has two axes or none.
 */
export function convertLoneAxisDots(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales: { x, y }, unread } = context;
  if ((x === undefined) === (y === undefined) || unread.x || unread.y)
    return null;
  return buildRug(facet.elements, context, x !== undefined, (element) => {
    const centre = dotCentre(element);
    return centre === null ? null : x !== undefined ? centre.x : centre.y;
  });
}

/**
 * Reads lines that each mark a place on one axis and run across the other.
 *
 * @param facet   - The mark's lines within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the lines are not one-dimensional.
 */
export function convertPositionLines(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const lines = facet.elements.map(line => ({
    x1: attributeNumber(line, 'x1'),
    x2: attributeNumber(line, 'x2'),
    y1: attributeNumber(line, 'y1'),
    y2: attributeNumber(line, 'y2'),
  }));
  const [first] = lines;
  if (!first || context.unread.x || context.unread.y)
    return null;
  const vertical = lines.every(line => line.x1 !== null && line.x1 === line.x2 && line.y1 !== line.y2);
  const horizontal = lines.every(line => line.y1 !== null && line.y1 === line.y2 && line.x1 !== line.x2);
  // Lines of different lengths say something with their length.
  if (vertical && lines.every(line => line.y1 === first.y1 && line.y2 === first.y2))
    return buildRug(facet.elements, context, true, line => attributeNumber(line, 'x1'));
  if (horizontal && lines.every(line => line.x1 === first.x1 && line.x2 === first.x2))
    return buildRug(facet.elements, context, false, line => attributeNumber(line, 'y1'));
  return null;
}

/**
 * Builds a rug layer from elements placed along one axis.
 *
 * @param elements - The mark's elements.
 * @param context  - The conversion context.
 * @param alongX   - Whether they are placed along x.
 * @param pixelOf  - Reads an element's place in pixels.
 * @returns The layer, or `null` when a place cannot be read as a number.
 */
function buildRug(
  elements: readonly Element[],
  context: ConversionContext,
  alongX: boolean,
  pixelOf: (element: Element) => number | null,
): ConvertedMark | null {
  const scale = alongX ? context.scales.x : context.scales.y;
  if (!isContinuous(scale))
    return null;

  const points: RugPoint[] = [];
  const drawn: Element[][] = [];
  for (const element of elements) {
    const pixel = pixelOf(element);
    const value = pixel === null ? null : toNumber(valueAtPixel(scale, pixel));
    if (value === null)
      continue;
    points.push(alongX ? { x: value } : { y: value });
    drawn.push([element]);
  }
  if (points.length === 0)
    return null;

  const token = `L${context.layerCount++}`;
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.RUG,
      orientation: alongX ? Orientation.VERTICAL : Orientation.HORIZONTAL,
      selectors: stampSeries(drawn, context.containerId, token),
      axes: axisConfig(context),
      data: points,
    },
  };
}
