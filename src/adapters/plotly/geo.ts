import type { ChoroplethPoint, MaidrLayer } from '../../type/grammar';
import type { PlotlyCalcData, PlotlyTrace } from './types';
import { TraceType } from '../../type/grammar';
import { scatterTraceScope, subplotCssPrefix } from './selectors';
import { plainPlotlyText } from './text';

/**
 * Biblioshiny shades by log1p(publications) but tells readers the original
 * count in the tooltip. Use that count only if it agrees with the shading
 * throughout the layer. A partial match would mix two different scales.
 *
 * @param data - Regions and projected centroids from the choropleth
 * @returns The original counts, or undefined for an ordinary map
 */
export function publicationCounts(data: ChoroplethPoint[]): ChoroplethPoint[] | undefined {
  const counts: ChoroplethPoint[] = [];
  for (const point of data) {
    const match = /^(.+) Publications: (\d+)$/.exec(plainPlotlyText(point.x));
    const count = Number(match?.[2]);
    if (!match || !Number.isSafeInteger(count) || Math.abs(Math.log1p(count) - point.y) > 1e-7)
      return undefined;
    counts.push({ ...point, x: match[1], y: count });
  }
  return counts;
}

/** One tooltip for the entire shape. R plotly often repeats it at every vertex. */
function shapeLabel(trace: PlotlyTrace): string {
  for (const source of [trace.hovertext, trace.text]) {
    if (Array.isArray(source) && !source.every(value => value === source[0]))
      return '';
    const label = plainPlotlyText(Array.isArray(source) ? source[0] : source);
    if (label)
      return label;
  }
  return '';
}

/**
 * Country Scientific Production draws a polygon in longitude and latitude.
 * Use its planar centroid for directional navigation, closing each island
 * separately at the gaps ggplotly leaves between them.
 */
function centroid(trace: PlotlyTrace): Pick<ChoroplethPoint, 'lon' | 'lat'> {
  const { x = [], y = [] } = trace;
  let area = 0;
  let lon = 0;
  let lat = 0;
  let start = 0;
  const length = Math.min(x.length, y.length);
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) {
      start = i + 1;
      continue;
    }
    const j = Number.isFinite(x[i + 1]) && Number.isFinite(y[i + 1]) ? i + 1 : start;
    const cross = Number(x[i]) * Number(y[j]) - Number(x[j]) * Number(y[i]);
    area += cross;
    lon += (Number(x[i]) + Number(x[j])) * cross;
    lat += (Number(y[i]) + Number(y[j])) * cross;
  }
  return area ? { lon: lon / (3 * area), lat: lat / (3 * area) } : {};
}

/** A marker's longitude and latitude, keeping gaps aligned with its metadata. */
function geographicPoints(trace: PlotlyTrace, calc: PlotlyCalcData[]): PlotlyTrace {
  const x: number[] = [];
  const y: number[] = [];
  const n = trace.locations?.length ?? Math.min(trace.lon?.length ?? 0, trace.lat?.length ?? 0);
  for (let i = 0; i < n; i++) {
    const [lon, lat] = calc[i]?.lonlat ?? [trace.lon?.[i], trace.lat?.[i]];
    x.push(lon ?? Number.NaN);
    y.push(lat ?? Number.NaN);
  }
  return { ...trace, x, y, text: trace.text || trace.locations };
}

interface MapPanel {
  traces: PlotlyTrace[];
  traceIndices: number[];
  calcdata: PlotlyCalcData[][];
}

interface Route {
  source: string;
  target: string;
  count: number;
  selector?: string;
}

type MarkerReader = (trace: PlotlyTrace, id: string, selectors?: string) => MaidrLayer | null;

/**
 * Read Biblioshiny's map overlays before the Cartesian area and line
 * readers see them. One country polygon or interpolated arc is one
 * observation, regardless of its vertex count.
 *
 * @param panel - Visible traces in a single panel, in draw order
 * @param markers - The scatter reader for geographic point traces
 * @returns The layers built and the panel indices they consumed
 */
export function readMapLayers(panel: MapPanel, markers: MarkerReader): { layers: MaidrLayer[]; consumed: Set<number> } {
  const consumed = new Set<number>();
  const layers: MaidrLayer[] = [];
  const countries: ChoroplethPoint[] = [];
  const fills: (string | undefined)[] = [];
  const routes: Route[] = [];
  let mapId = '';
  let routeId = '';
  let position = 0;

  panel.traces.forEach((trace, i) => {
    const id = String(panel.traceIndices[i]);
    if (trace.type === 'scatter' && trace.fill === 'toself' && trace.mode === 'lines') {
      const match = /^Country: (.+) N\.of Documents: (\d+|NA)$/.exec(shapeLabel(trace));
      if (!match)
        return;
      consumed.add(i);
      // The unshaded background contains all remaining countries with NA.
      const count = Number(match[2]);
      if (!Number.isSafeInteger(count))
        return;
      mapId ||= id;
      countries.push({ x: match[1], y: count, ...centroid(trace) });
      fills.push(scatterTraceScope(subplotCssPrefix(trace.xaxis, trace.yaxis), trace, 'path.js-fill'));
      return;
    }
    if (trace.type !== 'scattergeo')
      return;

    // The first map's class is "geo geo". Matching just its token would
    // include all maps. As for choropleths, validate the id before use.
    position++;
    const geo = trace.geo ?? 'geo';
    const group = /^geo\d*$/.test(geo)
      ? `.geolayer > g[class='geo ${geo}'] > g.frontplot > g.scatterlayer > g.trace.scattergeo:nth-of-type(${position})`
      : undefined;

    if ((trace.mode ?? 'markers').includes('markers')) {
      const points = geographicPoints(trace, panel.calcdata[i] ?? []);
      const layer = markers(points, id, group && `${group} > path.point`);
      if (layer)
        layers.push(layer);
      consumed.add(i);
      return;
    }

    if (trace.mode !== 'lines' || Math.min(trace.lon?.length ?? 0, trace.lat?.length ?? 0) < 2)
      return;
    const match = /^([^↔]+) ↔ ([^↔]+) Collaborations: (\d+)$/.exec(shapeLabel(trace));
    if (!match || !Number.isSafeInteger(Number(match[3])))
      return;
    consumed.add(i);
    routeId ||= id;
    routes.push({ source: match[1], target: match[2], count: Number(match[3]), selector: group && `${group} > path.js-line` });
  });

  if (countries.length) {
    layers.push({
      id: mapId,
      type: TraceType.CHOROPLETH,
      name: 'Country Scientific Production',
      axes: { x: { label: 'Country' }, y: { label: 'Documents' } },
      selectors: fills.every(fill => fill !== undefined) ? fills : undefined,
      data: countries,
    });
  }
  if (routes.length) {
    // Degree and number of joint publications are different quantities.
    // Keep partner navigation and comparison of counts independently usable.
    const paths = routes.map(route => route.selector);
    const selectors = paths.every(path => path !== undefined) ? paths : undefined;
    layers.push({
      id: routeId,
      type: TraceType.NETWORK,
      name: 'Country collaboration network',
      axes: { x: { label: 'Country' }, y: { label: 'Partner countries' } },
      selectors,
      data: routes.map(({ source, target }) => ({ source, target })),
    }, {
      id: `${routeId}-counts`,
      type: TraceType.DOT,
      name: 'Collaborations by country pair',
      axes: { x: { label: 'Country pair' }, y: { label: 'Collaborations' } },
      selectors,
      data: routes.map(({ source, target, count }) => ({ x: `${source} and ${target}`, y: count })),
    });
  }

  return { layers, consumed };
}
