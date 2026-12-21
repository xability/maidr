import type { MaidrLayer } from '@type/grammar';
import type { Trace } from './plot';
import type { ScatterView } from './scatterGroups';
import { TraceType } from '@type/grammar';
import { warnUnknownDiagramType, warnUnreadTypeGuide } from '@util/chartTypeLabel';
import { declaresSelectors, warnSelectors } from '@util/selectors';
import { AreaTrace } from './area';
import { BarTrace } from './bar';
import { BoxTrace } from './box';
import { BoxenTrace } from './boxen';
import { BumpTrace } from './bump';
import { Candlestick } from './candlestick';
import { ChoroplethTrace } from './choropleth';
import { ContourTrace } from './contour';
import { DirectedGraphTrace } from './directedGraph';
import { DivergingTrace } from './diverging';
import { DumbbellTrace } from './dumbbell';
import { ErrorBarTrace } from './errorBar';
import { FlowTrace } from './flow';
import { ForestTrace } from './forest';
import { FunnelTrace } from './funnel';
import { GanttTrace } from './gantt';
import { GaugeTrace } from './gauge';
import { Heatmap } from './heatmap';
import { HexbinTrace } from './hexbin';
import { Histogram } from './histogram';
import { LineTrace } from './line';
import { MosaicTrace } from './mosaic';
import { NetworkTrace } from './network';
import { ParallelTrace } from './parallel';
import { PercentileBandTrace } from './percentileBand';
import { PieTrace } from './pie';
import { PrCurveTrace } from './prCurve';
import { RadarTrace } from './radar';
import { RidgelineTrace } from './ridgeline';
import { RocTrace } from './roc';
import { RugTrace } from './rug';
import { ScatterTrace } from './scatter';
import { SegmentedTrace } from './segmented';
import { SequenceTrace } from './sequence';
import { createSmoothTrace } from './smoothtraceFactory';
import { StepTrace } from './step';
import { SurvivalTrace } from './survival';
import { TreemapTrace } from './treemap';
import { VennTrace } from './venn';
import { ViolinKdeTrace } from './violin';
import { ViolinBoxTrace } from './violinBox';
import { VolcanoTrace } from './volcano';
import { WaterfallTrace } from './waterfall';
import { WordCloudTrace } from './wordCloud';

/**
 * Abstract factory class for creating appropriate trace instances based on layer type.
 */
export abstract class TraceFactory {
  /**
   * Factory method for creating trace instances.
   *
   * Each layer's type maps directly to a trace class. No heuristic detection needed.
   */
  public static create(layer: MaidrLayer, view?: ScatterView): Trace {
    const trace = TraceFactory.build(layer, view);
    TraceFactory.reportUnresolvedSelectors(layer, trace);
    warnUnknownDiagramType(layer);
    warnUnreadTypeGuide(layer);
    return trace;
  }

  /**
   * Says so when a layer names elements and none of them became a highlight.
   *
   * Every trace resolves its `selectors` while it is built, and one that
   * resolves nothing still announces every point -- it only loses the outline.
   * That failure is silent by design (#750: one bad layer must not take the
   * figure down), which is exactly why it went unnoticed through the 4.x
   * contract changes: r-maidr's and py-maidr's bars, points and pies spoke
   * their values for weeks with nothing outlined. Checked here, once, for
   * every trace type, rather than at each of the dozens of places a model can
   * decline a selector.
   *
   * Three causes produce it, and the message names all three: a selector that
   * matches nothing in the SVG, a shape this layer type does not read, and a
   * payload attached before the chart finished drawing.
   *
   * @param layer - The layer the trace was built from
   * @param trace - The trace built from it
   */
  private static reportUnresolvedSelectors(layer: MaidrLayer, trace: Trace): void {
    if (!declaresSelectors(layer.selectors)) {
      return;
    }
    if (trace.getAllHighlightElements().length > 0) {
      return;
    }
    warnSelectors(
      layer,
      '`selectors` is set, but it resolved to no element this layer can highlight, so every '
      + 'point is announced and none is outlined. Check that the selectors match the rendered '
      + 'SVG, that their shape is one this layer type reads, and that the chart had finished '
      + 'drawing when MAIDR was initialised.',
    );
  }

  /**
   * Builds the trace class for a layer's type.
   *
   * @param layer - The layer to build a trace for
   * @param view - The legend and source of a scatter view, if grouped
   * @returns The trace
   */
  private static build(layer: MaidrLayer, view?: ScatterView): Trace {
    switch (layer.type) {
      // All three area variants share one class: the stacking is a property
      // of the layer it reads off `layer.type`, not a different navigation
      // model. Contrast the bar family, where DODGED/STACKED/NORMALIZED all
      // route to SegmentedTrace while BAR does not.
      case TraceType.AREA:
      case TraceType.NORMALIZED_AREA:
      case TraceType.STACKED_AREA:
        return new AreaTrace(layer);

      // One class, three marks. A dot plot draws a point where a bar chart
      // draws a bar and a lollipop adds a stem to the baseline; a reader
      // navigates one category and one value either way, so the difference
      // is in what the chart is called rather than in how it is read.
      case TraceType.BAR:
      case TraceType.DOT:
      case TraceType.LOLLIPOP:
        return new BarTrace(layer);

      case TraceType.BOX:
        return new BoxTrace(layer);

      case TraceType.BUMP:
        return new BumpTrace(layer);
      case TraceType.BOXEN:
        return new BoxenTrace(layer);

      case TraceType.CANDLESTICK:
        return new Candlestick(layer);

      case TraceType.DUMBBELL:
        return new DumbbellTrace(layer);

      case TraceType.ERROR_BAR:
        return new ErrorBarTrace(layer);

      case TraceType.ALLUVIAL:
      case TraceType.CHORD:
      case TraceType.SANKEY:
        // One class for all three: they are the same weighted graph drawn
        // three ways, and the layout changes nothing a reader navigates.
        return new FlowTrace(layer);

      case TraceType.CHOROPLETH:
        return new ChoroplethTrace(layer);

      case TraceType.CONTOUR:
        return new ContourTrace(layer);

      case TraceType.DIVERGING:
        return new DivergingTrace(layer);

      case TraceType.FUNNEL:
        return new FunnelTrace(layer);

      case TraceType.FOREST:
        return new ForestTrace(layer);

      case TraceType.GANTT:
        return new GanttTrace(layer);

      case TraceType.GAUGE:
        return new GaugeTrace(layer);

      case TraceType.HEATMAP:
        return new Heatmap(layer);

      case TraceType.HEXBIN:
        return new HexbinTrace(layer);

      case TraceType.HISTOGRAM:
        return new Histogram(layer);

      case TraceType.LINE:
        return new LineTrace(layer);

      case TraceType.PARALLEL:
        return new ParallelTrace(layer);

      case TraceType.PERCENTILE_BAND:
        return new PercentileBandTrace(layer);

      case TraceType.MANHATTAN:
      case TraceType.VOLCANO:
        // One class for both: they differ in what the x axis means -- effect
        // size against genomic position -- and in nothing a reader navigates,
        // the way POLAR_AREA and RADAR share RadarTrace.
        return new VolcanoTrace(layer);

      case TraceType.NETWORK:
        return new NetworkTrace(layer);

      case TraceType.DIRECTED_GRAPH:
        return new DirectedGraphTrace(layer);

      case TraceType.SEQUENCE:
        return new SequenceTrace(layer);

      case TraceType.VENN:
        return new VennTrace(layer);

      case TraceType.MOSAIC:
        return new MosaicTrace(layer);

      case TraceType.PIE:
        return new PieTrace(layer);

      // One class, two marks. A polar area draws its values as wedges and a
      // radar joins them into an outline; a reader navigates the same spokes
      // either way.
      case TraceType.POLAR_AREA:
      case TraceType.RADAR:
        return new RadarTrace(layer);

      case TraceType.RIDGELINE:
        return new RidgelineTrace(layer);
      case TraceType.PR_CURVE:
        return new PrCurveTrace(layer);
      case TraceType.ROC:
        return new RocTrace(layer);
      case TraceType.RUG:
        return new RugTrace(layer);

      case TraceType.SCATTER:
      case TraceType.SUNFLOWER:
        // One class for both: a sunflower plot is a scatter whose marks
        // carry a count, and nothing a reader navigates differs. The name is
        // what tells them the marks are not one-per-observation.
        return new ScatterTrace(layer, view);

      case TraceType.SMOOTH:
        return createSmoothTrace(layer);

      case TraceType.STEP:
        return new StepTrace(layer);

      case TraceType.ICICLE:
      case TraceType.SUNBURST:
      case TraceType.TREE:
      case TraceType.PACK:
      case TraceType.TREEMAP:
        // One class for all three: they are the same tree drawn three ways,
        // and the layout changes nothing a reader navigates. The sunburst's
        // angular panning is the one difference, and it reads `this.type`.
        return new TreemapTrace(layer);

      case TraceType.WATERFALL:
        return new WaterfallTrace(layer);

      case TraceType.WORD_CLOUD:
        return new WordCloudTrace(layer);

      case TraceType.DODGED:
      case TraceType.NORMALIZED:
      case TraceType.STACKED:
        return new SegmentedTrace(layer);

      case TraceType.SURVIVAL:
        return new SurvivalTrace(layer);

      case TraceType.VIOLIN_KDE:
        return new ViolinKdeTrace(layer);

      case TraceType.VIOLIN_BOX:
        return new ViolinBoxTrace(layer);

      default:
        throw new Error(`Invalid trace type: ${layer.type}`);
    }
  }
}
