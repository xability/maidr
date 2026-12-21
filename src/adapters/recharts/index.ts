/**
 * Recharts adapter for MAIDR.
 *
 * Provides utilities to convert Recharts chart data and SVG structure
 * into MAIDR's accessible format for audio sonification, text descriptions,
 * braille output, and keyboard navigation.
 *
 * @packageDocumentation
 */

export { convertRechartsToMaidr, normalizeRechartsSubplotGrid } from './converters';
export { MaidrRecharts } from './MaidrRecharts';
export { getPanelClassName, getRechartsSelector } from './selectors';
export type {
  BoxenLadderConfig,
  ErrorIntervalConfig,
  FlowLinkConfig,
  ForestPlotConfig,
  GanttChartConfig,
  GaugeDialConfig,
  HexbinLatticeConfig,
  HistogramBinConfig,
  MaidrRechartsProps,
  ParallelAxesConfig,
  PercentileBandConfig,
  PercentileBandEntry,
  PrCurveConfig,
  RechartsAdapterConfig,
  RechartsChartType,
  RechartsLayerConfig,
  RechartsRidgelineArea,
  RechartsSubplotConfig,
  RidgelineCurveConfig,
  ScatterSeriesConfig,
  SurvivalCurveConfig,
  VolcanoPointConfig,
  WaterfallStepConfig,
} from './types';
export { useRechartsAdapter } from './useRechartsAdapter';
