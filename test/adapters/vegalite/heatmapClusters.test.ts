/**
 * The clusters of a Vega-Lite heatmap, declared in `usermeta.maidr`, which is
 * also where Altair puts them.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';

let warn: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

/**
 * The layer a grid of two genes by two samples converts to.
 * @param maidr - The declaration, when the spec carries one
 * @param mark - The mark the spec draws
 * @returns The emitted layer
 */
function layerOf(maidr?: object, mark = 'rect'): MaidrLayer {
  const spec = {
    data: { values: [
      { sample: 's1', gene: 'g1', v: 1 },
      { sample: 's2', gene: 'g1', v: 2 },
      { sample: 's1', gene: 'g2', v: 3 },
      { sample: 's2', gene: 'g2', v: 4 },
    ] },
    mark,
    encoding: {
      x: { field: 'sample', type: 'nominal' },
      y: mark === 'rect' ? { field: 'gene', type: 'nominal' } : { field: 'v', type: 'quantitative' },
      ...(mark === 'rect' ? { color: { field: 'v', type: 'quantitative' } } : {}),
    },
    ...(maidr ? { usermeta: { maidr } } : {}),
  } as unknown as VegaLiteSpec;
  return vegaLiteToMaidr(spec).subplots[0][0].layers[0];
}

const PLAIN = { x: ['s1', 's2'], y: ['g1', 'g2'], points: [[1, 2], [3, 4]] };

describe('a vega-lite heatmap that declares clusters', () => {
  it('carries an object and a list as written, with the title and the name', () => {
    const layer = layerOf({
      type: 'heat',
      title: 'Genes',
      name: 'Expression',
      xClusters: { s1: 'Control', s2: 'Treated' },
      yClusters: ['K1', null],
    });

    expect(layer.type).toBe(TraceType.HEATMAP);
    expect(layer.title).toBe('Genes');
    expect(layer.name).toBe('Expression');
    expect(layer.data).toEqual({ ...PLAIN, xClusters: { s1: 'Control', s2: 'Treated' }, yClusters: ['K1', null] });
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads the undeclared chart as before', () => {
    expect(layerOf().data).toEqual(PLAIN);
  });

  it('reports a declaration on a mark that draws no grid', () => {
    const layer = layerOf({ type: 'heat', xClusters: ['A', 'B'] }, 'bar');

    expect(layer.type).not.toBe(TraceType.HEATMAP);
    expect(layer.data).not.toHaveProperty('xClusters');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"heat"'));
  });
});
