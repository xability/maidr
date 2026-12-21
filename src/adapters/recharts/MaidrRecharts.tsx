/**
 * Convenience wrapper component that combines Recharts adapter + Maidr component.
 *
 * Accepts Recharts-style configuration props and automatically converts
 * the data into MAIDR format, wrapping the children with the `<Maidr>` component.
 *
 * @example
 * ```tsx
 * import { MaidrRecharts } from 'maidr/recharts';
 * import { BarChart, Bar, XAxis, YAxis } from 'recharts';
 *
 * function AccessibleBarChart() {
 *   const data = [
 *     { name: 'Q1', revenue: 100 },
 *     { name: 'Q2', revenue: 200 },
 *     { name: 'Q3', revenue: 150 },
 *   ];
 *
 *   return (
 *     <MaidrRecharts
 *       id="sales-chart"
 *       title="Sales by Quarter"
 *       data={data}
 *       chartType="bar"
 *       xKey="name"
 *       yKeys={['revenue']}
 *       xLabel="Quarter"
 *       yLabel="Revenue ($)"
 *     >
 *       <BarChart data={data} width={400} height={300}>
 *         <XAxis dataKey="name" />
 *         <YAxis />
 *         <Bar dataKey="revenue" fill="#8884d8" />
 *       </BarChart>
 *     </MaidrRecharts>
 *   );
 * }
 * ```
 */

import type { JSX, ReactNode } from 'react';
import type { MaidrRechartsProps, RechartsPieAngles, RechartsRidgelineArea, RechartsSubplotConfig } from './types';
import { Children, useEffect, useMemo, useState } from 'react';
import { Maidr } from '../../maidr-component';
import { Orientation } from '../../type/grammar';
import { areaDataKeyFor, categoryAxisReversedFor, categoryAxisReversedPerPanelFor, categoryNamesFor, dotSeriesFor, firstPlaceFor, numberAxisFor, pieAnglesFor, ridgelineAreasFor, ridgelineAxisReversedFor, sankeyAlignFor, stepDirectionFor, tickFormatterFor, tickIntervalFor, timeAxisFor, zAxisFor } from './childProps';
import { convertRechartsToMaidr, missingRowWarning, normalizeRechartsSubplotGrid, ridgelineAreaWarning } from './converters';
import { getPanelClassName } from './selectors';
import { plottedKeyWarning, tickFormatterWarning, tickIndexWarning, useWarnOnce } from './useRechartsAdapter';

/**
 * Renders the multi-panel grid for subplot mode.
 *
 * Children-order contract: pass exactly one Recharts chart per panel, in
 * ROW-MAJOR order matching the `subplots` grid — the 1st child is panel
 * [0][0] (top-left), the 2nd is [0][1], and so on row by row. Each child is
 * wrapped in a generated `div.maidr-panel-<row>-<col>`; the adapter's
 * highlight selectors are scoped to that class, so a mismatched order means
 * a panel's narration would highlight a different panel's marks.
 *
 * Each grid row renders as a flex row so the visual layout matches the
 * config grid shape (MAIDR announces panels in visual reading order).
 */
function renderPanelGrid(
  subplots: RechartsSubplotConfig[] | RechartsSubplotConfig[][],
  columns: number | undefined,
  children: ReactNode,
): JSX.Element {
  const grid = normalizeRechartsSubplotGrid(subplots, columns);
  const childArray = Children.toArray(children);
  const panelCount = grid.reduce((count, row) => count + row.length, 0);
  if (childArray.length !== panelCount) {
    console.warn(
      `MaidrRecharts: expected ${panelCount} children (one chart per subplot panel, in row-major order), got ${childArray.length}`,
    );
  }

  // Flat child index of each row's first panel (row-major order).
  const rowOffsets: number[] = [];
  grid.reduce((offset, row) => {
    rowOffsets.push(offset);
    return offset + row.length;
  }, 0);

  return (
    <>
      {grid.map((row, rowIndex) => (
        <div key={rowIndex} style={{ display: 'flex' }}>
          {row.map((_, colIndex) => (
            <div key={colIndex} className={getPanelClassName(rowIndex, colIndex)}>
              {childArray[rowOffsets[rowIndex] + colIndex]}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/**
 * Wrapper component that makes Recharts charts accessible via MAIDR.
 *
 * This component extracts data configuration from props, converts it to
 * MAIDR's data format, and renders the Recharts children inside a `<Maidr>`
 * component for audio sonification, text descriptions, braille output,
 * and keyboard navigation.
 *
 * In subplot mode (`subplots` prop set) the children must be one Recharts
 * chart per panel in row-major grid order; each is wrapped in a generated
 * `.maidr-panel-<row>-<col>` div used to scope highlighting to that panel.
 * See {@link renderPanelGrid} for the full children-order contract.
 */
export function MaidrRecharts({
  id,
  title,
  subtitle,
  caption,
  data,
  chartType,
  xKey,
  yKeys,
  layers,
  subplots,
  columns,
  xLabel,
  yLabel,
  orientation,
  stepDirection,
  pieAngles,
  dotSeries,
  firstPlace,
  timeAxis,
  numberAxis,
  categoryNames,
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
  children,
}: MaidrRechartsProps): JSX.Element {
  // Read out of the chart subtree on every render, and cheaply: each walk is
  // depth-first and stops at the first element it wants. What must NOT be a
  // dependency of the conversion below is `children` itself — the parent
  // builds a fresh element tree every time it renders, so its identity is
  // never stable and the memo would never hold. These three scalars are the
  // whole of what the schema takes from it, so they are what it depends on;
  // the per-panel answers travel as their serialised form for the same reason.
  //
  // Simple and composed mode read the one chart's axes; subplot mode reads
  // each panel's own, since a panel is its own chart with its own axes and
  // the walk would otherwise stop at whichever axis it met first. Each panel
  // is asked with its own orientation, since a panel may override the grid's
  // and that is what decides which axis its categories are on.
  const categoryAxisReversed = subplots
    ? undefined
    : categoryAxisReversedFor(children, orientation === Orientation.HORIZONTAL);
  const perPanel = subplots
    ? categoryAxisReversedPerPanelFor(
        children,
        normalizeRechartsSubplotGrid(subplots, columns).flat(),
        orientation,
      )
    : undefined;
  // Serialised rather than joined so an empty grid stays empty: `''.split(',')`
  // is `['']`, which would claim a panel that is not there.
  const perPanelKey = perPanel === undefined ? undefined : JSON.stringify(perPanel);
  // The convention is on the `<Line type>` the chart already declares, so a
  // step chart need not say it twice. An explicit one still wins, which is how
  // the reading is corrected when the walk finds a curve that is not the one
  // meant. Subplot mode abstains for the same reason the axis walk does above
  // -- one verdict would read the first panel's curve onto every other -- so a
  // grid of step charts declares the convention, on the panel or on the grid.
  const resolvedStepDirection = subplots
    ? stepDirection
    : (stepDirection ?? stepDirectionFor(children));
  // The angles are on the `<Pie>` the chart already declares, read the same
  // way and with the same abstention in subplot mode. Serialised for the memo
  // for the reason the per-panel answers are.
  const resolvedPieAngles = subplots
    ? pieAngles
    : (pieAngles ?? pieAnglesFor(children));
  const pieAnglesKey = resolvedPieAngles === undefined ? undefined : JSON.stringify(resolvedPieAngles);
  // Which series draw their dots, read off the `<Line>`, `<Area>` or
  // `<Radar>` elements the chart declares: on a chart of several series, each
  // series' dots are named by their place among those. Simple mode only, the
  // one mode that builds a layer of several such series, and serialised for
  // the memo as the other answers are.
  const resolvedDotSeries = subplots || layers
    ? dotSeries
    : (dotSeries ?? dotSeriesFor(children, chartType));
  const dotSeriesKey = resolvedDotSeries === undefined ? undefined : JSON.stringify(resolvedDotSeries);
  // The key a ridgeline's `<Area>`s draw, which places each ridge on the page;
  // whether its first `<YAxis>` is reversed, which turns the page over; and
  // what names each `<Area>`, which pairs each ridge with its own band.
  // Simple mode only, as the others are, and never over what the config gives.
  // The `<Area>`s travel serialised for the memo, as the dot series do.
  const readsRidgeline = chartType === 'ridgeline' && !subplots;
  const ridgelinePlottedKey = readsRidgeline && ridgelineConfig?.plottedKey === undefined
    ? areaDataKeyFor(children)
    : undefined;
  const ridgelineAxisReversed = readsRidgeline && ridgelineConfig?.plottedAxisReversed === undefined
    && ridgelineAxisReversedFor(children);
  const ridgelineAreas = readsRidgeline && ridgelineConfig?.areas === undefined
    ? ridgelineAreasFor(children)
    : undefined;
  const ridgelineAreasKey = ridgelineAreas === undefined ? undefined : JSON.stringify(ridgelineAreas);
  // Found nowhere -- a `dataKey` that is a function, an `<Area>` wrapped in a
  // component of one's own -- the ridges keep their first-appearance order,
  // and no `<Area>` named after its group leaves the highlight to the order
  // they are declared in. Each is said once per mounted chart, as the hook
  // says it, from an effect.
  useWarnOnce(readsRidgeline && ridgelineConfig !== undefined && ridgelineConfig.plottedKey === undefined
    && ridgelinePlottedKey === undefined
    ? plottedKeyWarning(id, ', and no <Area> in the chart names one as a string dataKey')
    : undefined);
  useWarnOnce(readsRidgeline && ridgelineConfig !== undefined
    ? ridgelineAreaWarning({
        id,
        chartType,
        data,
        ridgelineConfig: ridgelineAreas === undefined ? ridgelineConfig : { ...ridgelineConfig, areas: ridgelineAreas },
        selectorOverride,
        subplots,
        layers,
      })
    : undefined);
  // Where `<Sankey align>` draws a node nothing flows out of: in the last
  // column, by default, or one column past its source. Simple mode only, and
  // never over what the config gives.
  const sankeyAlign = (chartType === 'sankey' || chartType === 'alluvial') && !subplots
    && flowConfig?.align === undefined
    ? sankeyAlignFor(children)
    : undefined;
  // Where a bump chart draws first place is on the `<YAxis reversed>` it
  // already declares, read the same way and with the same abstention.
  const resolvedFirstPlace = subplots
    ? firstPlace
    : (firstPlace ?? firstPlaceFor(children));
  // Whether `xKey` is drawn on a time scale is on the axis the chart already
  // declares, read the same way and with the same abstention.
  const resolvedTimeAxis = subplots
    ? timeAxis
    : (timeAxis ?? timeAxisFor(children, orientation === Orientation.HORIZONTAL));
  // Whether `xKey` is placed along a number axis, which decides whether the
  // marks after a missing row of `data` are where the rows say. Read the same
  // way and with the same abstention.
  const resolvedNumberAxis = subplots
    ? numberAxis
    : (numberAxis ?? numberAxisFor(children, orientation === Orientation.HORIZONTAL));
  // A chart Recharts draws out of place around a missing row says so once.
  const missingRows = useMemo(
    () => missingRowWarning({ id, data, chartType, xKey, layers, subplots, columns, numberAxis: resolvedNumberAxis }),
    [id, data, chartType, xKey, layers, subplots, columns, resolvedNumberAxis],
  );
  useWarnOnce(missingRows);
  // What the category axis prints is its `tickFormatter` called on each
  // row, so it is called here, on every render, and what it returns stands
  // in for it below: the function is as new on every render as `children`
  // is. Not called for a grid, as no panel's axis is read, nor where the
  // positions are announced as dates -- on a time axis, or as `Date` rows --
  // nor over names the config gives.
  const datedRows = xKey !== undefined && (data ?? []).some(row => row?.[xKey] instanceof Date);
  const formatter = subplots || categoryNames !== undefined || resolvedTimeAxis === true || datedRows
    ? undefined
    : tickFormatterFor(children, orientation === Orientation.HORIZONTAL, xKey);
  // How many ticks the category axis drew, counted on the page once Recharts
  // has drawn them: a formatter that reads its index is handed the place of
  // each among the drawn ticks, and which those are depends on their width.
  const drawnTicks = useDrawnTickCount(id, orientation === Orientation.HORIZONTAL, formatter !== undefined);
  const printed = formatter === undefined
    ? undefined
    : categoryNamesFor(
        data,
        xKey,
        formatter,
        tickIntervalFor(children, orientation === Orientation.HORIZONTAL),
        drawnTicks,
      );
  const resolvedCategoryNames = categoryNames ?? printed?.names;
  const categoryNamesKey = resolvedCategoryNames === undefined ? undefined : JSON.stringify(resolvedCategoryNames);
  // A formatter that throws leaves its rows read by their values, and says
  // so once, from an effect.
  useWarnOnce(printed !== undefined && printed.failed > 0
    ? tickFormatterWarning(id, printed.failed, printed.names.length, printed.firstError)
    : undefined);
  // A formatter that reads its index is read only where the drawn ticks are
  // known, and says so once.
  useWarnOnce(printed !== undefined && printed.unnamed > 0 && drawnTicks !== undefined
    ? tickIndexWarning(id, printed.unnamed, (data ?? []).filter(row => row != null).length)
    : undefined);

  // What a bubble chart sizes its symbols by is on the `<ZAxis>` it already
  // declares, read the same way and with the same abstention, and never over
  // a key the config names. Serialised for the memo as the other answers are.
  const readZAxis = chartType === 'scatter' && !subplots && scatterConfig?.zKey === undefined
    ? zAxisFor(children)
    : undefined;
  const zAxisKey = readZAxis === undefined ? undefined : JSON.stringify(readZAxis);

  const maidrData = useMemo(
    () => convertRechartsToMaidr({
      categoryAxisReversed,
      categoryAxisReversedPerPanel: perPanelKey === undefined
        ? undefined
        : (JSON.parse(perPanelKey) as boolean[]),
      stepDirection: resolvedStepDirection,
      pieAngles: pieAnglesKey === undefined
        ? undefined
        : (JSON.parse(pieAnglesKey) as RechartsPieAngles),
      dotSeries: dotSeriesKey === undefined
        ? undefined
        : (JSON.parse(dotSeriesKey) as (string | null)[]),
      firstPlace: resolvedFirstPlace,
      timeAxis: resolvedTimeAxis,
      numberAxis: resolvedNumberAxis,
      categoryNames: categoryNamesKey === undefined
        ? undefined
        : (JSON.parse(categoryNamesKey) as (string | number | null)[]),
      id,
      title,
      subtitle,
      caption,
      data,
      chartType,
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
      flowConfig: flowConfig === undefined || sankeyAlign === undefined
        ? flowConfig
        : { ...flowConfig, align: sankeyAlign },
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
      ridgelineConfig: ridgelineConfig === undefined
        ? undefined
        : {
            ...ridgelineConfig,
            ...(ridgelinePlottedKey === undefined ? {} : { plottedKey: ridgelinePlottedKey }),
            ...(ridgelineAxisReversed ? { plottedAxisReversed: true } : {}),
            ...(ridgelineAreasKey === undefined ? {} : { areas: JSON.parse(ridgelineAreasKey) as RechartsRidgelineArea[] }),
          },
      hexbinConfig,
      boxenConfig,
      scatterConfig: zAxisKey === undefined
        ? scatterConfig
        : { ...scatterConfig, ...(JSON.parse(zAxisKey) as { zKey: string; zLabel?: string }) },
      selectorOverride,
    }),
    // The three facts read out of `children` stand in for it, so a chart that
    // flips `reversed` is still picked up while a parent re-render that only
    // rebuilds the same subtree is not.
    [id, title, subtitle, caption, data, chartType, xKey, yKeys, layers, subplots, columns, xLabel, yLabel, orientation, categoryAxisReversed, perPanelKey, resolvedStepDirection, pieAnglesKey, dotSeriesKey, resolvedFirstPlace, resolvedTimeAxis, resolvedNumberAxis, categoryNamesKey, fillKeys, binConfig, flowConfig, sankeyAlign, volcanoConfig, errorConfig, forestConfig, survivalConfig, prCurveConfig, percentileBandConfig, waterfallConfig, ganttConfig, gaugeConfig, parallelConfig, ridgelineConfig, ridgelinePlottedKey, ridgelineAxisReversed, ridgelineAreasKey, hexbinConfig, boxenConfig, scatterConfig, zAxisKey, selectorOverride],
  );

  // A formatter that reads its index names the categories by the ticks
  // Recharts draws, which it draws again when the chart is resized. Marked
  // live, the reading of the new ticks replaces the old one under a reader
  // in the chart, who keeps their place, rather than waiting for them to
  // leave and come back.
  const byPlace = printed?.byPlace === true;
  const handed = useMemo(() => (byPlace ? { ...maidrData, live: true } : maidrData), [byPlace, maidrData]);

  return (
    <Maidr data={handed}>
      {subplots ? renderPanelGrid(subplots, columns, children) : children}
    </Maidr>
  );
}

/**
 * How many ticks the category axis of the chart drew, counted in the
 * chart's own article and again whenever the axis changes: Recharts draws
 * the ticks after its first render, and draws others when the chart is
 * resized. A reader on the chart keeps their place across the new
 * conversion and hears its names from their next focus on, as with any new
 * data for a chart that is not live.
 *
 * Recharts 3 draws a tick's label in `.recharts-xAxis-tick-labels`, apart
 * from the axis; Recharts 2 inside `.recharts-xAxis`.
 *
 * @param id - The chart's id, which names its `<article>`
 * @param horizontal - Whether the categories are on the `<YAxis>`
 * @param watch - Whether to count them at all
 * @returns The count, or `undefined` while no tick is drawn
 */
function useDrawnTickCount(id: string, horizontal: boolean, watch: boolean): number | undefined {
  const [count, setCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    const article = watch ? document.getElementById(`maidr-article-${id}`) : null;
    if (article === null)
      return undefined;
    const axis = horizontal ? 'yAxis' : 'xAxis';
    const containers = `.recharts-${axis}-tick-labels, .recharts-${axis}`;
    const labels = `.recharts-${axis}-tick-labels .recharts-cartesian-axis-tick-value, .recharts-${axis} .recharts-cartesian-axis-tick-value`;
    // None drawn yet is not a count: Recharts draws its ticks after its own
    // first render, and an axis under `hide` never does.
    const read = (): void => {
      const drawn = article.querySelectorAll(labels).length;
      setCount(drawn === 0 ? undefined : drawn);
    };
    // Only a change to the axis is counted again, not the outline and the
    // text MAIDR draws in the same article on every key.
    const touchesAxis = (record: MutationRecord): boolean =>
      (record.target instanceof Element && record.target.closest(containers) !== null)
      || [...record.addedNodes, ...record.removedNodes].some(node =>
        node instanceof Element && (node.matches(containers) || node.querySelector(containers) !== null));
    read();
    // Counted in the next frame rather than at once: Recharts redraws the
    // ticks and the marks in separate commits, and a reading taken between
    // them, handed to a reader in the chart, finds no mark to outline.
    let frame: number | null = null;
    const observer = new MutationObserver((records) => {
      if (frame === null && records.some(touchesAxis)) {
        frame = requestAnimationFrame(() => {
          frame = null;
          read();
        });
      }
    });
    observer.observe(article, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame !== null)
        cancelAnimationFrame(frame);
    };
  }, [id, horizontal, watch]);
  return count;
}
