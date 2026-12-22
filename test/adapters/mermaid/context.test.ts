/**
 * @jest-environment jsdom
 */

import type { MaidrLayer } from '@type/grammar';
import { describe, expect, it } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { convert, drawn, layersOf } from './helpers';

/**
 * What a diagram draws around its marks (`context.ts`), which a tactile
 * display draws with them.
 */

/**
 * The elements a layer names around its marks.
 *
 * @param layer - The layer
 * @returns The elements' ids
 */
function around(layer: MaidrLayer): string[] {
  return [layer.contextSelectors ?? []].flat().flatMap(one => [...document.querySelectorAll(one)]).map(one => one.id);
}

const flowchart = {
  getData: () => ({
    nodes: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
    edges: [{ start: 'A', end: 'B' }],
  }),
};

describe('what is drawn around a diagram\'s marks', () => {
  it('is the arrows between its boxes, leaving out links it does not draw and those to notes', () => {
    const svg = drawn('f', `<g class="edgePaths">
      <path id="shown" class="edge-thickness-normal flowchart-link"></path>
      <path id="hidden" class="edge-thickness-invisible"></path>
      <path id="note" class="transition note-edge"></path>
      <path id="f-edgeNote0" class="relation"></path>
    </g>`);
    const [layer] = layersOf(convert('flowchart-v2', flowchart, svg));

    expect(around(layer)).toEqual(['shown']);
    expect(TraceFactory.create(layer).getContextElements?.().map(one => one.id)).toEqual(['shown']);
  });

  it('is named inside its own diagram', () => {
    const svg = drawn('f', '<g class="edgePaths"><path id="own"></path></g>');
    document.body.insertAdjacentHTML('beforeend', '<svg id="other"><g class="edgePaths"><path id="theirs"></path></g></svg>');

    expect(around(layersOf(convert('flowchart-v2', flowchart, svg))[0])).toEqual(['own']);
  });

  it('is left unsaid where the drawing holds none', () => {
    expect(layersOf(convert('flowchart-v2', flowchart))[0]).not.toHaveProperty('contextSelectors');
  });
});
