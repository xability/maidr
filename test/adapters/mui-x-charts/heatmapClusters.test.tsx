/**
 * @jest-environment jsdom
 */

import type { MuiChartsAdapterConfig } from '@adapters/mui-x-charts/types';
import type { Maidr as MaidrData } from '@type/grammar';
import type { JSX } from 'react';
import { convertMuiChart } from '@adapters/mui-x-charts/converters';
import { useMuiChartsAdapter } from '@adapters/mui-x-charts/useMuiChartsAdapter';
import { describe, expect, it } from '@jest/globals';
import { render } from '@testing-library/react';
import { useRef } from 'react';

const PROPS = {
  width: 400,
  xAxis: [{ data: ['s1', 's2'] }],
  yAxis: [{ data: ['g1', 'g2'] }],
  series: [{ data: [[0, 0, 1], [1, 0, 2], [0, 1, 3], [1, 1, 4]] }],
};
const PLAIN = { x: ['s1', 's2'], y: ['g1', 'g2'], points: [[1, 2], [3, 4]] };

let latest: MaidrData | undefined;

/** Stands in for the Pro chart, which `chartType` names. */
function Chart(_props: typeof PROPS): JSX.Element {
  return <svg />;
}

const CHART = <Chart {...PROPS} />;

function Harness(config: Partial<MuiChartsAdapterConfig>): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  latest = useMuiChartsAdapter({ id: 'genes', chartType: 'heatmap', children: CHART, ...config }, ref);
  return <div ref={ref} />;
}

describe('an MUI X heatmap given clusters', () => {
  it('carries an object and a list as written', () => {
    const clusters = { xClusters: { s1: 'Control', s2: 'Treated' }, yClusters: ['K1', 'K2'] };

    const [layer] = convertMuiChart('heatmap', PROPS, '', 'genes', undefined, clusters).layers;

    expect(layer.data).toEqual({ ...PLAIN, ...clusters });
  });

  it('reads a heatmap without them as before', () => {
    expect(convertMuiChart('heatmap', PROPS, '').layers[0].data).toEqual(PLAIN);
  });

  it('publishes clusters that change after the first render', () => {
    const { rerender } = render(<Harness yClusters={['K1', 'K1']} />);
    expect(latest?.subplots[0][0].layers[0].data).toMatchObject({ yClusters: ['K1', 'K1'] });

    rerender(<Harness yClusters={['K1', 'K2']} />);

    expect(latest?.subplots[0][0].layers[0].data).toMatchObject({ yClusters: ['K1', 'K2'] });
  });
});
