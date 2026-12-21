/**
 * A grouped Vega-Lite scatter names its marks with the one selector of its
 * one layer, in the order of its points, on the drawn chart.
 *
 * Each colour group used to be a layer of its own, its points named by their
 * place in the mark. MAIDR inserts a hidden copy beside each element a
 * layer's selector names when it reads the layer, so a later group's places
 * counted the earlier groups' copies: on py-maidr's Altair iris scatter the
 * versicolor point at 4.9 by 2.4 was outlined on a setosa point at 5.2 by
 * 3.4, and the bind pass had to mark each group's points first. One layer is
 * read once, and MAIDR's view of each group reuses its marks by index.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { Maidr, MaidrLayer, ScatterPoint } from '@type/grammar';
import { initMaidrOnElement } from '@util/initMaidr';
import { JSDOM } from 'jsdom';
import { bindVegaLite } from '../../../src/vegalite-entry';

jest.mock('@util/initMaidr', () => ({
  initMaidrOnElement: jest.fn(),
}));

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  (initMaidrOnElement as jest.Mock).mockClear();
  warn.mockClear();
});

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

const SPEC: VegaLiteSpec = {
  data: { values: IRIS },
  mark: 'point',
  encoding: {
    x: { field: 'length', type: 'quantitative' },
    y: { field: 'width', type: 'quantitative' },
    color: { field: 'species', type: 'nominal' },
  },
} as unknown as VegaLiteSpec;

/** The same points faceted by panel: A draws rows 0, 2 and 3, B rows 1 and 4. */
const FACET_SPEC: VegaLiteSpec = {
  data: { values: IRIS.map((row, k) => ({ ...row, panel: ['A', 'B', 'A', 'A', 'B'][k] })) },
  facet: { column: { field: 'panel' } },
  spec: { mark: 'point', encoding: SPEC.encoding },
} as unknown as VegaLiteSpec;

/**
 * A chart whose scatter mark draws one path per row, each named by its row.
 * @param drawn - How many of the rows the mark draws, from the first
 * @returns The chart's container and its view
 */
function chart(drawn = IRIS.length): { container: HTMLElement; view: VegaView } {
  const paths = IRIS.slice(0, drawn).map((row, k) => `<path id="row-${k}" data-species="${row.species}"></path>`).join('');
  return chartOf(`<g class="mark-symbol role-mark marks">${paths}</g>`);
}

/**
 * The faceted chart: a cell per panel, its mark drawing the panel's rows in
 * order, each path named by its panel and place.
 * @returns The chart's container and its view
 */
function facetChart(): { container: HTMLElement; view: VegaView } {
  const cell = (panel: string, count: number): string => {
    const paths = Array.from({ length: count }, (_, k) => `<path id="${panel}-${k}"></path>`).join('');
    return `<g><g class="mark-symbol role-mark child_marks">${paths}</g></g>`;
  };
  return chartOf(`<g class="mark-group role-scope cell">${cell('A', 3)}${cell('B', 2)}</g>`);
}

/**
 * A chart drawn as the given SVG, with a view that answers nothing but its
 * container.
 * @param marks - The SVG's content
 * @returns The chart's container and its view
 */
function chartOf(marks: string): { container: HTMLElement; view: VegaView } {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="chart"><svg>${marks}</svg></div></body>`);
  const container = dom.window.document.querySelector('div') as HTMLElement;
  const view = {
    container: () => container,
    data: (name: string) => {
      throw new Error(`no dataset ${name}`);
    },
    runAsync: async (): Promise<unknown> => view,
    scale: () => undefined,
  } as unknown as VegaView;
  return { container, view };
}

/**
 * Insert a hidden copy beside every element a selector names, as MAIDR does
 * when it reads a layer (`Svg.selectAllElements`).
 * @param container - The chart's container
 * @param selector - The layer's selector
 */
function copyBeside(container: HTMLElement, selector: string): void {
  for (const element of Array.from(container.querySelectorAll(selector))) {
    const copy = element.cloneNode(true) as Element;
    copy.removeAttribute('id');
    copy.setAttribute('data-maidr-owned', 'true');
    element.insertAdjacentElement('afterend', copy);
  }
}

/**
 * Read a layer as MAIDR does: the elements its selector names, then a copy
 * inserted beside each.
 * @param container - The chart's container
 * @param layer - The layer
 * @returns The ids of the elements it names, none when it has no selector
 */
function readLayer(container: HTMLElement, layer: MaidrLayer): string[] {
  if (typeof layer.selectors !== 'string')
    return [];
  const named = Array.from(container.querySelectorAll(layer.selectors));
  copyBeside(container, layer.selectors);
  return named.map(element => element.id);
}

/**
 * The species each mark a layer names is drawn for, beside the group the
 * point at its place carries.
 * @param container - The chart's container
 * @param layer - The layer
 * @returns A pair per point
 */
function drawnAndRead(container: HTMLElement, layer: MaidrLayer): Array<[string | null, string | undefined]> {
  const marks = Array.from(container.querySelectorAll(layer.selectors as string));
  return (layer.data as ScatterPoint[]).map((point, k) => [marks[k]?.getAttribute('data-species') ?? null, point.zGroup]);
}

describe('a grouped vega-lite scatter, bound to its chart', () => {
  it('names every mark with one selector, the n-th the n-th point\'s', () => {
    const { container, view } = chart();

    bindVegaLite(view, SPEC);
    const maidr = (initMaidrOnElement as jest.Mock).mock.calls[0][0] as Maidr;
    const layers = maidr.subplots[0][0].layers;

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups?.levels).toEqual(['versicolor', 'setosa', 'virginica']);
    // Every point's mark is one drawn in its own group's colour.
    expect(drawnAndRead(container, layers[0])).toEqual(IRIS.map(row => [row.species, row.species]));
    expect(readLayer(container, layers[0])).toEqual(['row-0', 'row-1', 'row-2', 'row-3', 'row-4']);
    // Nothing is stamped on the chart's marks for it.
    expect(container.querySelectorAll('[data-maidr-group]')).toHaveLength(0);
  });

  it('names the same marks once MAIDR has inserted its copies among them', () => {
    const { container, view } = chart();

    bindVegaLite(view, SPEC);
    const maidr = (initMaidrOnElement as jest.Mock).mock.calls[0][0] as Maidr;
    const [layer] = maidr.subplots[0][0].layers;
    readLayer(container, layer);

    // The copies are told apart by MAIDR's own attribute, not by a place.
    const own = Array.from(container.querySelectorAll(layer.selectors as string)).filter(element => !element.hasAttribute('data-maidr-owned'));
    expect(own.map(element => element.id)).toEqual(['row-0', 'row-1', 'row-2', 'row-3', 'row-4']);
  });

  it('names its points in order on a scatter of thousands', () => {
    const species = ['setosa', 'versicolor', 'virginica'];
    const rows = Array.from({ length: 3000 }, (_, k) => ({ species: species[k % 3], length: k, width: k % 7 }));
    const paths = rows.map((row, k) => `<path id="row-${k}" data-species="${row.species}"></path>`).join('');
    const { container, view } = chartOf(`<g class="mark-symbol role-mark marks">${paths}</g>`);

    bindVegaLite(view, { ...SPEC, data: { values: rows } } as VegaLiteSpec);
    const maidr = (initMaidrOnElement as jest.Mock).mock.calls[0][0] as Maidr;
    const layers = maidr.subplots[0][0].layers;

    expect(layers).toHaveLength(1);
    expect(drawnAndRead(container, layers[0]).filter(([drawn, read]) => drawn !== read)).toEqual([]);
    expect(readLayer(container, layers[0])).toEqual(rows.map((_, k) => `row-${k}`));
  }, 30000);

  it('names each panel\'s own marks in a facet', () => {
    const { container, view } = facetChart();

    bindVegaLite(view, FACET_SPEC);
    const maidr = (initMaidrOnElement as jest.Mock).mock.calls[0][0] as Maidr;
    const layers = maidr.subplots.flat().flatMap(subplot => subplot.layers);
    const read = layers.map(layer => readLayer(container, layer));

    expect(layers.map(layer => (layer.data as ScatterPoint[]).map(point => point.zGroup))).toEqual([
      ['versicolor', 'virginica', 'setosa'],
      ['setosa', 'versicolor'],
    ]);
    expect(read).toEqual([['A-0', 'A-1', 'A-2'], ['B-0', 'B-1']]);
  });
});
