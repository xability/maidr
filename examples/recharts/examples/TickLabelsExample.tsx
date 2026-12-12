import type { JSX } from 'react';
import { useState } from 'react';
import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { MaidrRecharts } from '../../../src/adapters/recharts/MaidrRecharts';

const weeks = Array.from({ length: 40 }, (_, index) => ({ week: `w${index + 1}`, signups: 100 + index * 5 }));
const firstWeeks = weeks.slice(0, 5);
const quarterYear = weeks.slice(0, 12);

/** Prints a tick by its place among the ticks Recharts draws, not by the row's value. */
function byPlace(_: unknown, index: number): string {
  return `W${index + 1}`;
}

/**
 * A `tickFormatter` that reads its index, on three charts. Recharts hands it
 * the index among the ticks it draws, so where it draws only some, a
 * category is read by its label only where its tick is known to be drawn.
 */
export function TickLabelsExample(): JSX.Element {
  const [narrow, setNarrow] = useState(false);
  return (
    <div>
      <h2>Tick Labels</h2>
      <p>Five weeks: every tick is drawn, so each week is read by its label.</p>
      <MaidrRecharts id="tick-labels-all" title="Sign-ups, First Five Weeks" data={firstWeeks} chartType="bar" xKey="week" yKeys={['signups']} xLabel="Week" yLabel="Sign-ups">
        <BarChart width={400} height={200} data={firstWeeks}>
          <XAxis dataKey="week" tickFormatter={byPlace} />
          <YAxis />
          <Bar dataKey="signups" fill="#8884d8" isAnimationActive={false} />
        </BarChart>
      </MaidrRecharts>
      <p>Forty weeks: Recharts draws the ticks that fit, so each week is read by its value, and the console says why.</p>
      <MaidrRecharts id="tick-labels-thinned" title="Sign-ups by Week" data={weeks} chartType="bar" xKey="week" yKeys={['signups']} xLabel="Week" yLabel="Sign-ups">
        <BarChart width={400} height={200} data={weeks}>
          <XAxis dataKey="week" tickFormatter={byPlace} />
          <YAxis />
          <Bar dataKey="signups" fill="#8884d8" isAnimationActive={false} />
        </BarChart>
      </MaidrRecharts>
      <p>Forty weeks with every third tick drawn (interval 2): those weeks are read by their labels.</p>
      <MaidrRecharts id="tick-labels-every-third" title="Sign-ups by Week, Every Third Tick" data={weeks} chartType="bar" xKey="week" yKeys={['signups']} xLabel="Week" yLabel="Sign-ups">
        <BarChart width={400} height={200} data={weeks}>
          <XAxis dataKey="week" tickFormatter={byPlace} interval={2} />
          <YAxis />
          <Bar dataKey="signups" fill="#8884d8" isAnimationActive={false} />
        </BarChart>
      </MaidrRecharts>
      <p>Twelve weeks, drawn narrower on request: Recharts then draws half the ticks, and a reader in the chart hears the weeks by their values from their next key, in the same place.</p>
      <button type="button" onClick={() => setNarrow(!narrow)}>{narrow ? 'Draw it wider' : 'Draw it narrower'}</button>
      <MaidrRecharts id="tick-labels-resize" title="Sign-ups, First Twelve Weeks" data={quarterYear} chartType="bar" xKey="week" yKeys={['signups']} xLabel="Week" yLabel="Sign-ups">
        <BarChart width={narrow ? 250 : 600} height={200} data={quarterYear}>
          <XAxis dataKey="week" tickFormatter={byPlace} />
          <YAxis />
          <Bar dataKey="signups" fill="#8884d8" isAnimationActive={false} />
        </BarChart>
      </MaidrRecharts>
    </div>
  );
}
