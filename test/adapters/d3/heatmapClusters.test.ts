/**
 * @jest-environment jsdom
 */

import type { D3HeatmapConfig } from '@adapters/d3/types';
import type { HeatmapData } from '@type/grammar';
import { bindD3Heatmap } from '@adapters/d3/binders/heatmap';
import { afterEach, describe, expect, it } from '@jest/globals';

afterEach(() => {
  document.body.innerHTML = '';
});

/**
 * The data a joined grid of two rows by two columns converts to.
 * @param config - The options the case adds
 * @returns The emitted data
 */
function dataOf(config: Partial<D3HeatmapConfig> = {}): HeatmapData {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'chart';
  ['g1', 'g2'].forEach((y, row) => ['s1', 's2'].forEach((x, column) => {
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    svg.appendChild(Object.assign(rect, { __data__: { x, y, value: row * 2 + column + 1 } }));
  }));
  document.body.appendChild(svg);
  return bindD3Heatmap(svg, { selector: 'rect', ...config }).layer.data as HeatmapData;
}

const PLAIN = { x: ['s1', 's2'], y: ['g1', 'g2'], points: [[1, 2], [3, 4]] };

describe('a d3 heatmap given clusters', () => {
  it('carries an object and a list as written', () => {
    expect(dataOf({ xClusters: { s1: 'Control', s2: 'Treated' }, yClusters: ['K1', 'K2'] })).toEqual({
      ...PLAIN,
      xClusters: { s1: 'Control', s2: 'Treated' },
      yClusters: ['K1', 'K2'],
    });
  });

  it('reads a heatmap without them as before', () => {
    expect(dataOf()).toEqual(PLAIN);
  });
});
