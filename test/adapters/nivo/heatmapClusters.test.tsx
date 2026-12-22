/**
 * @jest-environment jsdom
 */

import type { NivoAdapterConfig } from '@adapters/nivo/types';
import type { Maidr as MaidrData } from '@type/grammar';
import type { JSX } from 'react';
import { nivoToMaidr } from '@adapters/nivo/converters';
import { useNivoAdapter } from '@adapters/nivo/useNivoAdapter';
import { describe, expect, it } from '@jest/globals';
import { render } from '@testing-library/react';
import { useRef } from 'react';

const CONFIG: NivoAdapterConfig = {
  id: 'genes',
  type: 'heatmap',
  props: {
    data: [
      { id: 'g1', data: [{ x: 's1', y: 1 }, { x: 's2', y: 2 }] },
      { id: 'g2', data: [{ x: 's1', y: 3 }, { x: 's2', y: 4 }] },
    ],
  },
};
const PLAIN = { x: ['s1', 's2'], y: ['g1', 'g2'], points: [[1, 2], [3, 4]] };

let latest: MaidrData | undefined;

function Harness(config: NivoAdapterConfig): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  latest = useNivoAdapter(config, ref);
  return <div ref={ref} />;
}

/**
 * The first layer's data.
 * @param maidr - The figure
 * @returns The data
 */
function dataOf(maidr: MaidrData | undefined): unknown {
  return maidr?.subplots[0][0].layers[0].data;
}

describe('a nivo heatmap given clusters', () => {
  it('carries an object and a list as written', () => {
    const maidr = nivoToMaidr({ ...CONFIG, xClusters: { s1: 'Control', s2: 'Treated' }, yClusters: ['K1', 'K2'] });

    expect(dataOf(maidr)).toEqual({ ...PLAIN, xClusters: { s1: 'Control', s2: 'Treated' }, yClusters: ['K1', 'K2'] });
  });

  it('reads a heatmap without them as before', () => {
    expect(dataOf(nivoToMaidr(CONFIG))).toEqual(PLAIN);
  });

  it('publishes clusters that change after the first render', () => {
    const { rerender } = render(<Harness {...CONFIG} yClusters={['K1', 'K1']} />);
    expect(dataOf(latest)).toMatchObject({ yClusters: ['K1', 'K1'] });

    rerender(<Harness {...CONFIG} yClusters={['K1', 'K2']} />);

    expect(dataOf(latest)).toMatchObject({ yClusters: ['K1', 'K2'] });
  });
});
