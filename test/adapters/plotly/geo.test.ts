/**
 * @jest-environment jsdom
 */

import type { PlotlyCalcData, PlotlyGraphDiv, PlotlyTrace } from '@adapters/plotly/types';
import type { MaidrLayer } from '@type/grammar';
import { extractPlotlyData } from '@adapters/plotly/extractor';
import { describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';

function layers(traces: PlotlyTrace[], calcdata: PlotlyCalcData[][] = []): MaidrLayer[] {
  const div = document.createElement('div') as PlotlyGraphDiv;
  div._fullData = traces;
  div._fullLayout = {};
  div.calcdata = calcdata;
  return extractPlotlyData(div)?.subplots.flat().flatMap(panel => panel.layers) ?? [];
}

const shaded: PlotlyTrace = {
  type: 'choropleth',
  locations: ['ITALY', 'USA'],
  z: [Math.log1p(12), Math.log1p(60)],
  text: ['<b>ITALY</b><br>Publications: 12', '<b>USA</b><br>Publications: 60'],
};

// plotly::plot_geo repeats the tooltip on every interpolated vertex.
function arc(pair: string, count: number): PlotlyTrace {
  return {
    type: 'scattergeo',
    mode: 'lines',
    lon: Array.from({ length: 102 }, (_, i) => 12 - i),
    lat: Array.from({ length: 102 }, (_, i) => 40 + i / 10),
    text: Array.from({ length: 102 }, () => `<b>${pair}</b><br>Collaborations: ${count}`),
  };
}

describe('Biblioshiny world collaboration map', () => {
  it('keeps the geographic reading when no collaboration met the threshold', () => {
    const result = layers([shaded], [[{ ct: [12, 42] }, { ct: [-99, 40] }]]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: TraceType.CHOROPLETH,
      axes: { y: { label: 'Publications' } },
      data: [{ x: 'ITALY', y: 12, lon: 12, lat: 42 }, { x: 'USA', y: 60, lon: -99, lat: 40 }],
    });
  });

  it('keeps the original scale throughout if one tooltip disagrees with it', () => {
    const [map] = layers([{ ...shaded, z: [Math.log1p(12), 40] }]);

    expect(map.axes?.y?.label).toBe('Value');
    expect(map.data).toMatchObject([{ y: Math.log1p(12) }, { y: 40 }]);
  });

  it('exposes partners and counts separately and highlights each arc once', () => {
    const result = layers([
      shaded,
      arc('ITALY ↔ USA', 5),
      { ...arc('ITALY ↔ FRANCE', 1), visible: 'legendonly' },
      { ...arc('USA ↔ SOUTH KOREA', 8), text: '<b>USA ↔ SOUTH KOREA</b><br>Collaborations: 8' },
    ]);

    expect(result.map(layer => layer.type)).toEqual([TraceType.CHOROPLETH, TraceType.NETWORK, TraceType.DOT]);
    expect(result[1].data).toEqual([{ source: 'ITALY', target: 'USA' }, { source: 'USA', target: 'SOUTH KOREA' }]);
    expect(result[2].data).toEqual([{ x: 'ITALY and USA', y: 5 }, { x: 'USA and SOUTH KOREA', y: 8 }]);
    expect(result[2].selectors).toEqual(result[1].selectors);
    const div = document.createElement('div');
    div.innerHTML = `<svg><g class="geolayer"><g class="geo geo"><g class="layer frontplot"><g class="scatterlayer">
      <g class="trace scattergeo"><path class="js-line" id="first"/></g>
      <g class="trace scattergeo"><path class="js-line" id="second"/></g>
      </g></g></g></g></svg>`;
    expect((result[1].selectors as string[]).map(s => div.querySelector(s)?.id)).toEqual(['first', 'second']);
  });

  it('does not infer a collaboration count from a line width or mixed labels', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = layers([shaded, { ...arc('A ↔ B', 1), text: ['A ↔ B Collaborations: 1', 'A ↔ B Collaborations: 2'] }]);

      expect(result.map(layer => layer.type)).toEqual([TraceType.CHOROPLETH]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('scattergeo'));
    } finally {
      warn.mockRestore();
    }
  });
});

describe('ggplotly country production', () => {
  it('reads one value per shaded polygon and skips the unshaded NA background', () => {
    const polygon = { type: 'scatter', fill: 'toself', mode: 'lines', x: [10, 14, 14, 10], y: [40, 40, 42, 42] };
    const result = layers([
      { ...polygon, uid: 'italy', text: 'Country:  ITALY <br />N.of Documents:  8' },
      { ...polygon, uid: 'france', text: 'Country:  FRANCE \nN.of Documents:  NA' },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: TraceType.CHOROPLETH,
      data: [{ x: 'ITALY', y: 8, lon: 12, lat: 41 }],
      selectors: ['.subplot.xy .scatterlayer g.trace.traceitaly path.js-fill'],
    });
  });

  it('leaves an unrelated filled scatter on the existing area path', () => {
    const [area] = layers([{ type: 'scatter', mode: 'lines', fill: 'toself', x: [1, 2, 3], y: [1, 2, 1], text: 'Country: A' }]);

    expect(area.type).toBe(TraceType.AREA);
  });
});

describe('scattergeo markers', () => {
  it('keeps the labels and measurements aligned after a missing coordinate', () => {
    const [markers] = layers([{
      type: 'scattergeo',
      mode: 'markers',
      geo: 'geo2',
      lon: [-71, null, 12],
      lat: [40, 52, 42],
      text: ['A', 'B', 'C'],
      marker: { size: [10, 12, 14] },
    }]);

    expect(markers.type).toBe(TraceType.SCATTER);
    expect(markers.axes).toEqual({ x: { label: 'Longitude' }, y: { label: 'Latitude' } });
    expect(markers.data).toEqual([{ x: -71, y: 40, label: 'A', z: 10 }, { x: 12, y: 42, label: 'C', z: 14 }]);
    expect(markers.selectors).toContain('g[class=\'geo geo2\']');
  });

  it('uses resolved location coordinates and withdraws selectors for unsafe panel ids', () => {
    const [markers] = layers([{ type: 'scattergeo', mode: 'markers', geo: 'geo, *', locations: ['ITA', 'XYZ'] }], [
      [{ lonlat: [12.2, 43.47] }, { lonlat: [null, null] }],
    ]);

    expect(markers.data).toEqual([{ x: 12.2, y: 43.47, label: 'ITA' }]);
    expect(markers.selectors).toBeUndefined();
  });
});
