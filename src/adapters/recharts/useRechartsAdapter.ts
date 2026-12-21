/**
 * React hook for converting Recharts configuration into MAIDR data.
 *
 * Provides a memoized conversion from Recharts adapter config to MaidrData,
 * suitable for passing to the `<Maidr>` component's `data` prop.
 *
 * @example
 * ```tsx
 * import { Maidr } from 'maidr/react';
 * import { useRechartsAdapter } from 'maidr/recharts';
 *
 * // Define data outside the component or useMemo to keep a stable reference.
 * const chartData = [{ name: 'Q1', value: 100 }, { name: 'Q2', value: 200 }];
 * const yKeys = ['value'];
 *
 * function MyChart() {
 *   const maidrData = useRechartsAdapter({
 *     id: 'sales-chart',
 *     title: 'Sales by Quarter',
 *     data: chartData,
 *     chartType: 'bar',
 *     xKey: 'name',
 *     yKeys,
 *     xLabel: 'Quarter',
 *     yLabel: 'Revenue',
 *   });
 *
 *   return (
 *     <Maidr data={maidrData}>
 *       <BarChart data={chartData}>
 *         <Bar dataKey="value" />
 *       </BarChart>
 *     </Maidr>
 *   );
 * }
 * ```
 */

import type { Maidr } from '@type/grammar';
import type { RechartsAdapterConfig } from './types';
import { useEffect, useMemo, useRef } from 'react';
import { convertRechartsToMaidr, missingRowWarning, ridgelineAreaWarning } from './converters';

/**
 * What the console says of a ridgeline with no `ridgelineConfig.plottedKey`:
 * that it is read in the order its groups first appear.
 *
 * `<MaidrRecharts>` reads the key off the chart's `<Area dataKey>` and lists
 * the ridges bottom first, as they are drawn; this hook reads nothing off the
 * chart, and the component finds nothing to read when the `dataKey` is a
 * function or the `<Area>` is wrapped in a component of one's own. Without
 * the key the first group is read as the lowest ridge, which the recipe draws
 * at the top.
 *
 * @param id - The chart's id
 * @param unread - Why the component found no key, said after the config's
 * @returns The warning
 */
export function plottedKeyWarning(id: string, unread = ''): string {
  return `[maidr/recharts] Ridgeline "${id}" has no ridgelineConfig.plottedKey${unread}, so its ridges are `
    + 'read in the order their groups first appear in data, the first as the lowest. Set it to '
    + 'the key the <Area>s draw, and they are read bottom first, as drawn.';
}

/**
 * What the console says of a chart whose category axis's `tickFormatter`
 * threw: which rows are read by their values, and what it threw first.
 *
 * @param id - The chart's id
 * @param failed - How many rows the formatter threw on
 * @param rows - How many rows the chart has
 * @param error - What it threw first
 * @returns The warning
 */
export function tickFormatterWarning(id: string, failed: number, rows: number, error: unknown): string {
  const said = error instanceof Error ? error.message : String(error);
  return `[maidr/recharts] Chart "${id}": the category axis's tickFormatter threw on ${failed} of ${rows} rows `
    + `(${said}). Those categories are read by their values, not by what the axis prints.`;
}

/**
 * What the console says of a chart whose category axis's `tickFormatter`
 * reads its index, where some rows are read by their values because their
 * tick may not be drawn: Recharts numbers only the ticks it draws (#1921).
 *
 * @param id - The chart's id
 * @param unnamed - How many rows are read by their values
 * @param rows - How many rows the chart has
 * @returns The warning
 */
export function tickIndexWarning(id: string, unnamed: number, rows: number): string {
  return `[maidr/recharts] Chart "${id}": the category axis's tickFormatter reads its index, and Recharts `
    + 'draws only some of the ticks and passes the index among those, so '
    + `${unnamed} of ${rows} categories are read by their values. Set interval={0} on the axis to draw `
    + 'every tick, or pass categoryNames.';
}

/**
 * Says a warning on the console once for each mounted chart, from an effect
 * rather than while rendering.
 *
 * The chart remembers what it has said, so a re-render says nothing again,
 * and neither does React's development check that runs a new chart's effects
 * twice. A chart unmounted and mounted again is a new chart and says it
 * again. Nothing is kept outside the chart, so nothing outlives it.
 *
 * @param warning - What to say, or `undefined` for nothing
 */
export function useWarnOnce(warning: string | undefined): void {
  const said = useRef(new Set<string>());
  useEffect(() => {
    if (warning === undefined || said.current.has(warning)) {
      return;
    }
    said.current.add(warning);
    console.warn(warning);
  }, [warning]);
}

/**
 * Converts Recharts configuration into MAIDR data format.
 *
 * The result is memoized: it only recomputes when individual config
 * fields change. You do **not** need to stabilize the config object
 * reference itself — the hook destructures it and tracks each field
 * independently. However, fields that are arrays or objects (`data`,
 * `yKeys`, `layers`, `subplots`, `fillKeys`, `binConfig`) are compared
 * by reference. Define them outside the component or wrap them in
 * `useMemo` to avoid unnecessary recomputation on every render: each
 * recomputation is a new object for `<Maidr>`, which then forgets the point
 * a reader who stepped away from the chart would come back to. `dotSeries`
 * and `categoryNames` are compared by their content, so they can be written
 * inline.
 *
 * In subplot mode (`subplots` set), the hook — unlike `<MaidrRecharts>` —
 * does NOT wrap your charts in panel container divs. You must render each
 * panel's chart inside a container matching the generated panel scope
 * (`<div className="maidr-panel-<row>-<col>">`, row-major grid positions)
 * or set `panelSelector` on each panel config to your own unique selector.
 *
 * It reads nothing out of your chart's own elements either, which
 * `<MaidrRecharts>` does: `stepDirection`, `categoryAxisReversed`,
 * `categoryAxisReversedPerPanel`, `pieAngles`, `dotSeries`, `firstPlace`,
 * `timeAxis`, `numberAxis` and `categoryNames` are derived there from the `<Line>`,
 * `<Area>`, `<Radar>`, `<Pie>`, `<XAxis>` and `<YAxis>` inside its children.
 * A category axis's `tickFormatter` is not called here: give what it prints
 * as `categoryNames`, one entry per row of `data`. Through this
 * hook they are yours to state, and every field of the config is forwarded —
 * a field left out of the rebuilt object below is one silently discarded from
 * a caller's config.
 *
 * @param config - Recharts adapter configuration
 * @returns MaidrData ready to pass to `<Maidr data={...}>`
 */
export function useRechartsAdapter(config: RechartsAdapterConfig): Maidr {
  const {
    id,
    title,
    subtitle,
    caption,
    data,
    chartType,
    categoryAxisReversed,
    categoryAxisReversedPerPanel,
    stepDirection,
    pieAngles,
    dotSeries,
    firstPlace,
    timeAxis,
    numberAxis,
    categoryNames,
    xKey,
    yKeys,
    layers,
    subplots,
    columns,
    xLabel,
    yLabel,
    orientation,
    fillKeys,
    binConfig,
    flowConfig,
    volcanoConfig,
    errorConfig,
    forestConfig,
    survivalConfig,
    prCurveConfig,
    percentileBandConfig,
    waterfallConfig,
    ganttConfig,
    gaugeConfig,
    parallelConfig,
    ridgelineConfig,
    hexbinConfig,
    boxenConfig,
    scatterConfig,
    selectorOverride,
  } = config;
  useWarnOnce(chartType === 'ridgeline' && ridgelineConfig !== undefined && ridgelineConfig.plottedKey === undefined
    ? plottedKeyWarning(id)
    : undefined);
  useWarnOnce(ridgelineAreaWarning({ id, chartType, data, ridgelineConfig, selectorOverride, subplots, layers }));
  const missingRows = useMemo(
    () => missingRowWarning({ id, data, chartType, xKey, layers, subplots, columns, numberAxis }),
    [id, data, chartType, xKey, layers, subplots, columns, numberAxis],
  );
  useWarnOnce(missingRows);
  // Serialised, as `<MaidrRecharts>` serialises what it reads off its
  // children: the list is usually written inline, a new array on every
  // render, and a new MAIDR object makes `<Maidr>` forget the place a reader
  // who stepped away would come back to.
  const dotSeriesKey = dotSeries === undefined ? undefined : JSON.stringify(dotSeries);
  // The names too: `data.map(...)` written inline is a new array every render.
  const categoryNamesKey = categoryNames === undefined ? undefined : JSON.stringify(categoryNames);

  return useMemo(
    () => convertRechartsToMaidr({
      id,
      title,
      subtitle,
      caption,
      data,
      chartType,
      categoryAxisReversed,
      categoryAxisReversedPerPanel,
      stepDirection,
      pieAngles,
      dotSeries: dotSeriesKey === undefined
        ? undefined
        : (JSON.parse(dotSeriesKey) as (string | null)[]),
      firstPlace,
      timeAxis,
      numberAxis,
      categoryNames: categoryNamesKey === undefined
        ? undefined
        : (JSON.parse(categoryNamesKey) as (string | number | null)[]),
      xKey,
      yKeys,
      layers,
      subplots,
      columns,
      xLabel,
      yLabel,
      orientation,
      fillKeys,
      binConfig,
      flowConfig,
      volcanoConfig,
      errorConfig,
      forestConfig,
      survivalConfig,
      prCurveConfig,
      percentileBandConfig,
      waterfallConfig,
      ganttConfig,
      gaugeConfig,
      parallelConfig,
      ridgelineConfig,
      hexbinConfig,
      boxenConfig,
      scatterConfig,
      selectorOverride,
    }),
    [id, title, subtitle, caption, data, chartType, categoryAxisReversed, categoryAxisReversedPerPanel, stepDirection, pieAngles, dotSeriesKey, firstPlace, timeAxis, numberAxis, categoryNamesKey, xKey, yKeys, layers, subplots, columns, xLabel, yLabel, orientation, fillKeys, binConfig, flowConfig, volcanoConfig, errorConfig, forestConfig, survivalConfig, prCurveConfig, percentileBandConfig, waterfallConfig, ganttConfig, gaugeConfig, parallelConfig, ridgelineConfig, hexbinConfig, boxenConfig, scatterConfig, selectorOverride],
  );
}
