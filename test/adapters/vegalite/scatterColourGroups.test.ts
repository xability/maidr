/**
 * A Vega-Lite scatter coloured by a nominal or ordinal field is one layer
 * whose points each carry their colour group as `zGroup`, with the groups
 * listed in the order the legend lists them, so MAIDR reads the whole cloud
 * and each group in turn on the layer's own marks.
 *
 * Read as one layer, the groups could not be told apart: py-maidr's Altair
 * iris scatter, coloured by species under a legend titled "Species", was
 * announced as one cloud of 150 points ("Sepal Length (cm) is 4.4, Sepal
 * Width (cm) are 2.9, 3, 3.2"), no species was ever said, and PageUp found
 * "No additional layer". Until MAIDR 5.2 read the groups of one layer, each
 * group was a layer of its own, its points named by their places in the mark.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { Maidr, MaidrLayer, ScatterPoint } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterAll, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { makeView } from './fixtures/testView';

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

afterAll(() => {
  warn.mockRestore();
});

const IRIS = [
  { species: 'versicolor', length: 7.0, width: 3.2 },
  { species: 'setosa', length: 5.1, width: 3.5 },
  { species: 'virginica', length: 6.3, width: 3.3 },
  { species: 'setosa', length: 4.9, width: 3.0 },
  { species: 'versicolor', length: 6.4, width: 3.2 },
];
const LENGTH = { field: 'length', type: 'quantitative', title: 'Sepal Length (cm)' };
const WIDTH = { field: 'width', type: 'quantitative', title: 'Sepal Width (cm)' };
const SPECIES = { field: 'species', type: 'nominal', title: 'Species' };
const POINTS = { mark: 'point', encoding: { x: LENGTH, y: WIDTH, color: SPECIES } };
const REPEATED = { mark: 'point', encoding: { x: { field: { repeat: 'column' }, type: 'quantitative' }, y: WIDTH, color: SPECIES } };
const MEAN_RULE = { mark: 'rule', encoding: { y: { aggregate: 'mean', field: 'width', type: 'quantitative' } } };
const PANELLED = IRIS.map((row, k) => ({ ...row, panel: ['A', 'B', 'A', 'A', 'B'][k] }));
/** Every point of a single view's mark, under either name its group can have. */
const MARKS = 'g.mark-symbol.role-mark.marks path, g.mark-symbol.role-mark.layer_0_marks path';
const WEIGHT = { field: 'weight', type: 'quantitative', title: 'Weight (g)' };
const WEIGHED = IRIS.map((row, k) => ({ ...row, weight: [12, 8, 15, 7, 11][k] }));

/**
 * A point mark over the iris rows.
 * @param color - The colour channel, if any
 * @returns The spec
 */
function scatter(color?: Record<string, unknown>): Record<string, unknown> {
  return {
    data: { values: IRIS },
    mark: 'point',
    encoding: { x: LENGTH, y: WIDTH, ...(color ? { color } : {}) },
  };
}

/**
 * Every layer of a chart, panel by panel.
 * @param maidr - The converted chart
 * @returns Its layers
 */
function layersOf(maidr: Maidr): MaidrLayer[] {
  return maidr.subplots.flat().flatMap(subplot => subplot.layers);
}

/**
 * The points of a layer, as x and y.
 * @param layer - The layer
 * @returns Its points
 */
function pointsOf(layer: MaidrLayer): Array<[number, number]> {
  return (layer.data as ScatterPoint[]).map(point => [point.x, point.y]);
}

/**
 * The group each point of a layer is in.
 * @param layer - The layer
 * @returns The groups, in the order of the points
 */
function groupsOf(layer: MaidrLayer): Array<string | undefined> {
  return (layer.data as ScatterPoint[]).map(point => point.zGroup);
}

/**
 * The legend order of each scatter of a chart, `undefined` for a layer that
 * has no groups.
 * @param maidr - The converted chart
 * @returns Each panel's layers' levels
 */
function levelsOf(maidr: Maidr): Array<Array<string[] | undefined>> {
  return maidr.subplots.flat().map(subplot => subplot.layers.map(layer => layer.scatterGroups?.levels));
}

describe('a vega-lite scatter coloured by a field', () => {
  it('reads the scatter as one layer, each point in the group the legend names it by', () => {
    const layers = layersOf(vegaLiteToMaidr(scatter(SPECIES) as VegaLiteSpec));

    // Before 5.2: a layer per group, ids 0, 0.1 and 0.2, the legend's title
    // as each one's z axis.
    expect(layers.map(layer => [layer.id, layer.type, layer.name])).toEqual([['0', TraceType.SCATTER, undefined]]);
    expect(layers[0].scatterGroups).toEqual({ label: 'Species', levels: ['versicolor', 'setosa', 'virginica'] });
    expect(groupsOf(layers[0])).toEqual(['versicolor', 'setosa', 'virginica', 'setosa', 'versicolor']);
    // No measurement is drawn, so no z axis names one.
    expect(layers[0].axes?.z).toBeUndefined();
    expect((layers[0].data as ScatterPoint[]).every(point => point.z === undefined)).toBe(true);
  });

  it('lists the points in the order of their rows, which is the order of the marks its one selector names', () => {
    const layers = layersOf(vegaLiteToMaidr(scatter(SPECIES) as VegaLiteSpec));

    // The mark draws row k as its group's k-th element, whatever its colour.
    expect(pointsOf(layers[0])).toEqual(IRIS.map(row => [row.length, row.width]));
    expect(layers[0].selectors).toBe(MARKS);
  });

  it('titles the groups by the colour field where the channel has no title', () => {
    const layers = layersOf(vegaLiteToMaidr(scatter({ field: 'species', type: 'nominal' }) as VegaLiteSpec));

    expect(layers[0].scatterGroups?.label).toBe('species');
  });

  it('lists the groups in the order of the colour scale, as the legend does', () => {
    const view = makeView({ data_0: IRIS }, { color: ['setosa', 'versicolor', 'virginica'] });

    const layers = layersOf(vegaLiteToMaidr(scatter(SPECIES) as VegaLiteSpec, view));

    expect(layers[0].scatterGroups?.levels).toEqual(['setosa', 'versicolor', 'virginica']);
    // The points stay in drawn order: only the legend is sorted.
    expect(groupsOf(layers[0])).toEqual(['versicolor', 'setosa', 'virginica', 'setosa', 'versicolor']);
    expect(layers[0].selectors).toBe(MARKS);
  });

  it('lists the groups the colour scale leaves out after those it lists, as their rows first name them', () => {
    const view = makeView({ data_0: IRIS }, { color: ['virginica'] });

    const layers = layersOf(vegaLiteToMaidr(scatter(SPECIES) as VegaLiteSpec, view));

    expect(layers[0].scatterGroups?.levels).toEqual(['virginica', 'versicolor', 'setosa']);
  });

  it('lists no group of a shared legend that none of the layer\'s points is in', () => {
    const view = makeView({ data_0: IRIS.slice(0, 2) }, { color: ['setosa', 'versicolor', 'virginica'] });
    const spec = { ...scatter(SPECIES), data: { values: IRIS.slice(0, 2) } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec, view));

    expect(layers[0].scatterGroups?.levels).toEqual(['setosa', 'versicolor']);
  });

  describe('converted without a view', () => {
    it('outlines the points where the spec\'s rows are the points drawn, and says nothing', () => {
      warn.mockClear();

      const layers = layersOf(vegaLiteToMaidr(scatter(SPECIES) as VegaLiteSpec));

      expect(layers[0].selectors).toBe(MARKS);
      expect(warn).not.toHaveBeenCalled();
    });

    it('outlines rows interleaved over thousands of points, which one selector names in order', () => {
      warn.mockClear();
      const species = ['setosa', 'versicolor', 'virginica'];
      const rows = Array.from({ length: 3000 }, (_, k) => ({ species: species[k % 3], length: k, width: k % 7 }));

      const layers = layersOf(vegaLiteToMaidr({ ...scatter(SPECIES), data: { values: rows } } as VegaLiteSpec));

      // Before 5.2 each group named its places, a range for nearly every
      // point, and past 100,000 tests of one the groups went unoutlined.
      expect(layers).toHaveLength(1);
      expect(layers[0].selectors).toBe(MARKS);
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([
      // A predicate, which is applied without a view; an expression is not,
      // and leaves the layer unread (#1863).
      ['a filter that drops a row', { transform: [{ filter: { field: 'length', gt: 5 } }] }],
      ['a sort', { transform: [{ window: [{ op: 'rank', as: 'rank' }], sort: [{ field: 'length' }] }] }],
      ['an order channel', { encoding: { ...POINTS.encoding, order: { field: 'length', type: 'quantitative' } } }],
      ['a missing position', { data: { values: [...IRIS, { species: 'setosa', length: null, width: 3 }] } }],
    ])('gives no selector where %s makes the drawn points other than the rows, and warns once', (_what, change) => {
      warn.mockClear();

      const layers = layersOf(vegaLiteToMaidr({ ...scatter(SPECIES), ...change } as VegaLiteSpec));

      // Read from the spec's rows, the n-th mark would be another point than
      // the n-th announced, and in another group as often as not.
      expect(layers).toHaveLength(1);
      expect(layers[0].selectors).toBeUndefined();
      expect(layers[0].scatterGroups?.levels?.length).toBeGreaterThan(1);
      expect(warn.mock.calls.filter(([message]) => String(message).includes('without an outline'))).toHaveLength(1);
    });

    it('reads no point when a position is a field a calculate adds, which the spec\'s rows do not hold', () => {
      warn.mockClear();
      // Null for the rows of 5 or less, which Vega then leaves undrawn.
      const spec = {
        ...scatter(SPECIES),
        transform: [{ calculate: 'datum.length > 5 ? datum.length : null', as: 'long' }],
        encoding: { ...POINTS.encoding, x: { field: 'long', type: 'quantitative' } },
      };

      const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

      // Without a view the calculate is not run: no row holds the position,
      // so neither where the points are nor which ones Vega draws can be
      // known from them. The layer is read with no points and no selector,
      // and said to be (#1854).
      expect(layers.flatMap(layer => layer.data as unknown[])).toEqual([]);
      expect(layers.map(layer => layer.selectors)).toEqual(layers.map(() => undefined));
      expect(warn.mock.calls.filter(([message]) => String(message).includes('"long"'))).toHaveLength(1);
    });

    it('outlines the points through a transform that only adds a field', () => {
      warn.mockClear();

      const layers = layersOf(vegaLiteToMaidr({ ...scatter(SPECIES), transform: [{ calculate: 'datum.length * 10', as: 'mm' }] } as VegaLiteSpec));

      expect(layers[0].selectors).toBe(MARKS);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it('reads the rows the spec\'s own filter leaves, which are the rows the mark draws', () => {
    // As Vega-Lite 5.23 compiles the spec and Vega 5.33 runs it: the filter
    // runs in `data_0`, the table the mark is drawn from, and drops row 3,
    // the setosa point at 4.9 by 3.0.
    const kept = [IRIS[0], IRIS[1], IRIS[2], IRIS[4]];
    const view = makeView(
      { source_0: IRIS, data_0: kept, marks: kept.map(datum => ({ datum })) },
      { color: ['setosa', 'versicolor', 'virginica'] },
    );
    const spec = { ...scatter(SPECIES), transform: [{ filter: 'datum.length > 5' }] };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec, view));

    // The points are the marks drawn: versicolor's second is the fourth,
    // where the unfiltered rows would have made it the fifth.
    expect(layers[0].scatterGroups?.levels).toEqual(['setosa', 'versicolor', 'virginica']);
    expect(pointsOf(layers[0])).toEqual([[7.0, 3.2], [5.1, 3.5], [6.3, 3.3], [6.4, 3.2]]);
    expect(groupsOf(layers[0])).toEqual(['versicolor', 'setosa', 'virginica', 'versicolor']);
    expect(layers[0].selectors).toBe(MARKS);
  });

  it('reads each panel of a facet as one layer of that panel\'s points and groups', () => {
    const spec = {
      data: { values: PANELLED },
      facet: { column: { field: 'panel' } },
      spec: { mark: 'point', encoding: { x: LENGTH, y: WIDTH, color: SPECIES } },
    };

    const [a, b] = vegaLiteToMaidr(spec as VegaLiteSpec, makeView({ source_0: PANELLED }), { id: 'iris' }).subplots[0];

    // Each panel lists the groups its own rows are in.
    expect(a.layers.map(groupsOf)).toEqual([['versicolor', 'virginica', 'setosa']]);
    expect(b.layers.map(groupsOf)).toEqual([['setosa', 'versicolor']]);
    expect(b.layers[0].scatterGroups).toEqual({ label: 'Species', levels: ['setosa', 'versicolor'] });
    // B's selector names B's marks only, in the order B draws them.
    expect(b.layers[0].selectors).toBe(
      'g[data-maidr-cell="iris-0-1"] g.mark-symbol.role-mark.child_marks path, '
      + 'g[data-maidr-cell="iris-0-1"] g.mark-symbol.role-mark.child_layer_0_marks path',
    );
  });

  it('reads an ordinal colour as groups too', () => {
    const layers = layersOf(vegaLiteToMaidr(scatter({ field: 'species', type: 'ordinal' }) as VegaLiteSpec));

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups?.levels).toHaveLength(3);
  });

  it.each([
    ['by one value only', { datum: 'all' }],
    ['by a binned field', { field: 'width', type: 'ordinal', bin: true }],
  ])('gives a scatter coloured %s no groups and no measurement', (_, color) => {
    const layers = layersOf(vegaLiteToMaidr(scatter(color) as VegaLiteSpec));

    expect(layers).toHaveLength(1);
    expect(layers[0].name).toBeUndefined();
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].axes?.z).toBeUndefined();
    expect((layers[0].data as ScatterPoint[]).every(point => point.zGroup === undefined && point.z === undefined)).toBe(true);
  });

  it('gives a scatter whose rows are all of one group no groups', () => {
    const spec = { ...scatter(SPECIES), data: { values: IRIS.filter(row => row.species === 'setosa') } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(groupsOf(layers[0])).toEqual([undefined, undefined]);
  });

  it('gives a scatter its spec declares one layer no groups', () => {
    const spec = { ...scatter(SPECIES), usermeta: { maidr: { type: TraceType.SCATTER, name: 'Flowers' } } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

    expect(layers).toHaveLength(1);
    expect(layers[0].name).toBe('Flowers');
    expect(layers[0].scatterGroups).toBeUndefined();
  });

  it('keeps the scatter one layer among a layered spec\'s layers', () => {
    const spec = {
      data: { values: IRIS },
      layer: [
        { mark: 'point', encoding: { x: LENGTH, y: WIDTH, color: SPECIES } },
        { mark: 'line', encoding: { x: LENGTH, y: WIDTH } },
      ],
    };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

    expect(layers.map(layer => [layer.id, layer.type, layer.scatterGroups?.levels])).toEqual([
      ['0', TraceType.SCATTER, ['versicolor', 'setosa', 'virginica']],
      ['1', TraceType.LINE, undefined],
    ]);
    expect(layers[0].selectors).toBe('g.mark-symbol.role-mark.layer_0_marks path');
  });

  it('names a concat panel on its one scatter layer', () => {
    const spec = { data: { values: IRIS }, hconcat: [{ title: 'Iris', ...scatter(SPECIES) }, { ...scatter() }] };

    const [first] = vegaLiteToMaidr(spec as VegaLiteSpec).subplots[0];

    expect(first.layers.map(layer => [layer.id, layer.title, layer.scatterGroups?.levels])).toEqual([
      ['0_0', 'Iris', ['versicolor', 'setosa', 'virginica']],
    ]);
    expect(first.layers[0].selectors).toBe(
      'g.mark-symbol.role-mark.concat_0_marks path, g.mark-symbol.role-mark.concat_0_layer_0_marks path',
    );
  });

  it.each([
    [
      'a repeat',
      { data: { values: IRIS }, repeat: { column: ['length', 'width'] }, spec: REPEATED },
      [[['versicolor', 'setosa', 'virginica']], [['versicolor', 'setosa', 'virginica']]],
    ],
    [
      'a layered concat child',
      { hconcat: [{ data: { values: IRIS }, layer: [POINTS, MEAN_RULE] }, scatter()] },
      [[['versicolor', 'setosa', 'virginica']], [undefined]],
    ],
    [
      'a facet of a layered spec',
      { data: { values: PANELLED }, facet: { column: { field: 'panel' } }, spec: { layer: [POINTS, MEAN_RULE] } },
      [[['versicolor', 'virginica', 'setosa']], [['setosa', 'versicolor']]],
    ],
    [
      'a repeat of a layered spec',
      { data: { values: IRIS }, repeat: { column: ['length', 'width'] }, spec: { layer: [REPEATED, MEAN_RULE] } },
      [[['versicolor', 'setosa', 'virginica']], [['versicolor', 'setosa', 'virginica']]],
    ],
    [
      'a nested layer of a concat child',
      { hconcat: [{ data: { values: IRIS }, layer: [{ layer: [POINTS] }, MEAN_RULE] }, scatter()] },
      [[['versicolor', 'setosa', 'virginica']], [undefined]],
    ],
    [
      'a nested layer of a facet',
      { data: { values: PANELLED }, facet: { column: { field: 'panel' } }, spec: { layer: [{ layer: [POINTS] }, MEAN_RULE] } },
      [[['versicolor', 'virginica', 'setosa']], [['setosa', 'versicolor']]],
    ],
    [
      'a nested layer of a repeat',
      { data: { values: IRIS }, repeat: { column: ['length', 'width'] }, spec: { layer: [{ layer: [REPEATED] }, MEAN_RULE] } },
      [[['versicolor', 'setosa', 'virginica']], [['versicolor', 'setosa', 'virginica']]],
    ],
  ])('reads the groups of a scatter in %s', (_, spec, levels) => {
    const maidr = vegaLiteToMaidr(spec as VegaLiteSpec);

    // Each panel's scatter is its first layer.
    expect(levelsOf(maidr).map(panel => panel.slice(0, 1))).toEqual(levels);
  });

  it('names a group of a null or missing colour as the legend does', () => {
    // As Vega-Lite 5.23 and 6.5 compile it and Vega 5.33 and 6.4 run it: the
    // colour scale's domain holds null and undefined first, and the legend
    // labels them "null" and "undefined".
    const rows = [
      { species: 'setosa', length: 5.1, width: 3.5 },
      { species: null, length: 4.9, width: 3.0 },
      { species: 'virginica', length: 6.3, width: 3.3 },
      { length: 5.8, width: 2.7 },
      { species: 'setosa', length: 5.4, width: 3.9 },
    ];
    const view = makeView({ data_0: rows }, { color: [null, undefined, 'setosa', 'virginica'] });
    const spec = { ...scatter(SPECIES), data: { values: rows } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec, view));

    expect(layers[0].scatterGroups?.levels).toEqual(['null', 'undefined', 'setosa', 'virginica']);
    expect(groupsOf(layers[0])).toEqual(['setosa', 'null', 'virginica', 'undefined', 'setosa']);
  });

  it('groups a scatter of two groups, one of them a single point', () => {
    const spec = { ...scatter(SPECIES), data: { values: IRIS.filter(row => row.species !== 'virginica').slice(0, 3) } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

    expect(layers[0].scatterGroups?.levels).toEqual(['versicolor', 'setosa']);
    expect(groupsOf(layers[0])).toEqual(['versicolor', 'setosa', 'setosa']);
  });
});

describe('a vega-lite scatter grouped by shape', () => {
  it('reads the shape\'s legend where the colour names no group', () => {
    const view = makeView({ data_0: IRIS }, { shape: ['setosa', 'versicolor', 'virginica'] });
    const spec = { ...scatter(), encoding: { x: LENGTH, y: WIDTH, shape: SPECIES } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec, view));

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups).toEqual({ label: 'Species', levels: ['setosa', 'versicolor', 'virginica'] });
    expect(groupsOf(layers[0])).toEqual(['versicolor', 'setosa', 'virginica', 'setosa', 'versicolor']);
  });

  it('reads the colour\'s groups where both name some', () => {
    const rows = IRIS.map((row, k) => ({ ...row, site: k % 2 === 0 ? 'North' : 'South' }));
    const spec = {
      data: { values: rows },
      mark: 'point',
      encoding: { x: LENGTH, y: WIDTH, color: { field: 'site', type: 'nominal' }, shape: SPECIES },
    };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

    expect(layers[0].scatterGroups).toEqual({ label: 'site', levels: ['North', 'South'] });
  });
});

describe('a vega-lite scatter that draws a third measurement', () => {
  /**
   * A point mark over the weighed iris rows.
   * @param channels - The channels beside x and y
   * @returns The spec
   */
  function weighed(channels: Record<string, unknown>): VegaLiteSpec {
    return { data: { values: WEIGHED }, mark: 'point', encoding: { x: LENGTH, y: WIDTH, ...channels } } as unknown as VegaLiteSpec;
  }

  /** The measurement each point of a layer carries. */
  const depthsOf = (layer: MaidrLayer): unknown[] => (layer.data as ScatterPoint[]).map(point => point.z);

  it('reads a bubble chart\'s size field as each point\'s z, named by the channel', () => {
    const layers = layersOf(vegaLiteToMaidr(weighed({ size: WEIGHT })));

    // Before 5.2: x and y only, the weight never said.
    expect(layers).toHaveLength(1);
    expect(depthsOf(layers[0])).toEqual([12, 8, 15, 7, 11]);
    expect(layers[0].axes?.z).toEqual({ label: 'Weight (g)' });
    expect(layers[0].scatterGroups).toBeUndefined();
  });

  it('reads a colour along a continuous scale as each point\'s z, named by the field without a title', () => {
    const layers = layersOf(vegaLiteToMaidr(weighed({ color: { field: 'weight', type: 'quantitative' } })));

    expect(depthsOf(layers[0])).toEqual([12, 8, 15, 7, 11]);
    expect(layers[0].axes?.z).toEqual({ label: 'weight' });
  });

  it('reads the colour where colour and size both measure', () => {
    const layers = layersOf(vegaLiteToMaidr(weighed({ color: WIDTH, size: WEIGHT })));

    // A point carries one z; the colour is the channel other layers name z by.
    expect(depthsOf(layers[0])).toEqual(WEIGHED.map(row => row.width));
    expect(layers[0].axes?.z).toEqual({ label: 'Sepal Width (cm)' });
  });

  it('reads colour as the group and size as the measurement, together', () => {
    const layers = layersOf(vegaLiteToMaidr(weighed({ color: SPECIES, size: WEIGHT })));

    expect(layers).toHaveLength(1);
    expect(layers[0].data).toEqual(WEIGHED.map(row => ({ x: row.length, y: row.width, z: row.weight, zGroup: row.species })));
    expect(layers[0].axes?.z).toEqual({ label: 'Weight (g)' });
    expect(layers[0].scatterGroups).toEqual({ label: 'Species', levels: ['versicolor', 'setosa', 'virginica'] });
  });

  it('carries a cluster column the legend does not show, and only then', () => {
    const rows = WEIGHED.map((row, k) => ({ ...row, cluster: [1, 1, 2, null, ' '][k] }));
    const spec = (colour: Record<string, unknown>): VegaLiteSpec =>
      ({ ...weighed({ color: colour }), data: { values: rows } });
    const clustersOf = (layer: MaidrLayer): unknown[] => (layer.data as ScatterPoint[]).map(point => point.cluster);

    const bySpecies = layersOf(vegaLiteToMaidr(spec(SPECIES)));
    expect(clustersOf(bySpecies[0])).toEqual([1, 1, 2, undefined, undefined]);
    expect(bySpecies[0].data[3 as never]).not.toHaveProperty('cluster');

    const byCluster = layersOf(vegaLiteToMaidr(spec({ field: 'cluster', type: 'nominal' })));
    expect(clustersOf(byCluster[0]).every(cluster => cluster === undefined)).toBe(true);
  });

  it('leaves a point no z where its row holds no measurement', () => {
    const rows = WEIGHED.map((row, k) => ({ ...row, weight: [12, null, Number.NaN, '7', 'heavy'][k] }));

    const layers = layersOf(vegaLiteToMaidr({ ...weighed({ size: WEIGHT }), data: { values: rows } } as VegaLiteSpec));

    // Read as 0, a missing weight would be heard as the lightest point.
    expect(depthsOf(layers[0])).toEqual([12, undefined, undefined, 7, undefined]);
    expect((layers[0].data as ScatterPoint[]).map(point => 'z' in point)).toEqual([true, false, false, true, false]);
  });

  it.each([
    ['a constant size', { size: { value: 80 } }],
    ['a binned size', { size: { field: 'weight', type: 'quantitative', bin: true } }],
    ['a size that counts rows', { size: { aggregate: 'count', type: 'quantitative' } }],
    ['a size by category', { size: { field: 'species', type: 'ordinal' } }],
  ])('names no z for %s', (_what, channels) => {
    const layers = layersOf(vegaLiteToMaidr(weighed(channels)));

    expect(depthsOf(layers[0])).toEqual(WEIGHED.map(() => undefined));
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it('keeps the measurement of a scatter its spec declares one layer', () => {
    const spec = { ...weighed({ color: SPECIES, size: WEIGHT }), usermeta: { maidr: { type: TraceType.SCATTER, name: 'Flowers' } } };

    const layers = layersOf(vegaLiteToMaidr(spec as VegaLiteSpec));

    expect(depthsOf(layers[0])).toEqual([12, 8, 15, 7, 11]);
    expect(layers[0].scatterGroups).toBeUndefined();
  });
});

describe('a Vega-Lite scatter on a logarithmic scale', () => {
  it('declares the axis the encoding puts on one', () => {
    const spec = {
      data: { values: IRIS },
      mark: 'point',
      encoding: { x: { ...LENGTH, scale: { type: 'log' } }, y: WIDTH },
    };
    const [layer] = layersOf(vegaLiteToMaidr(spec as unknown as VegaLiteSpec));

    expect(layer.axes?.x?.scale).toBe('log');
    expect(layer.axes?.y?.scale).toBeUndefined();
  });
});
