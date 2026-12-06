import type { MaidrLayer, SmoothPoint } from '@type/grammar';
import { Svg } from '@util/svg';
import { SmoothTrace } from './smooth';

/**
 * Represents a smooth trace with SVG coordinates for rendering data points using svg_x and svg_y values.
 */
export class SmoothTraceSvgXY extends SmoothTrace {
  /**
   * Creates a new SmoothTraceSvgXY instance for a given layer.
   * @param layer - The MAIDR layer containing smooth trace data with SVG coordinates
   */
  public constructor(layer: MaidrLayer) {
    super(layer);
  }

  /**
   * Maps data points to SVG circle elements using svg_x and svg_y coordinates from the data.
   * @param selectors - Optional array of CSS selectors for line elements
   * @returns Array of SVG element arrays for each line, or null if selectors are invalid or all mappings failed
   */
  protected override mapToSvgElements(selectors?: string[]): SVGElement[][] | null {
    if (!selectors || selectors.length !== this.lineValues.length) {
      return null;
    }

    const svgElements: SVGElement[][] = [];
    let allFailed = true;
    for (let r = 0; r < selectors.length; r++) {
      const expected = this.lineValues[r].length;

      // Prefer real DOM elements when the selector already returns one per
      // data point (the D3 binder case). Pass shouldClone=false so the live
      // painted circles (not pre-hidden clones) flow through to the
      // HighlightService, which in turn clones them into a visible ring.
      // Cloning a hidden clone would inherit `visibility="hidden"` and the
      // highlight would never appear.
      //
      // Only elements drawn where they stand count, as for a line: a marker
      // template matplotlib writes into a `<defs>` beside the curve matches
      // a `g[id=...] path` selector too, and is neither a point's mark nor
      // the curve the markers below are placed beside.
      const domElements = SmoothTraceSvgXY.drawnMatches(selectors[r]);
      if (domElements.length === expected && domElements.length > 0) {
        allFailed = false;
        svgElements.push(domElements);
        this.offerStrokeBeside(domElements);
        continue;
      }

      // Fallback: build overlay circles from svg_x/svg_y on the data points
      // (useful for path-only smooth curves that render a single <path>).
      const lineElement = domElements[0] ?? null;
      if (!lineElement) {
        svgElements.push([]);
        continue;
      }
      // The curve is the series' shape; the circles below are only samples
      // along it, and a display drawing them alone shows a beaded string
      // where the chart shows a line.
      this.lineElements.push(lineElement as SVGElement);

      const dataPoints = this.points?.[r] as SmoothPoint[];
      const centres = dataPoints.flatMap(pt =>
        typeof pt.svg_x === 'number' && typeof pt.svg_y === 'number'
          ? [{ cx: pt.svg_x, cy: pt.svg_y }]
          : [],
      );
      const linePointElements = Svg.createCircleElements(centres, lineElement);

      if (linePointElements.length > 0) {
        allFailed = false;
      }
      svgElements.push(linePointElements);
    }

    if (allFailed) {
      return null;
    }
    return svgElements;
  }
}
