/**
 * Core converters that turn a Vega-Lite specification (and optionally its
 * compiled Vega view) into a MAIDR JSON schema.
 *
 * The converter handles:
 *   - Single-view specs (`mark` + `encoding`)
 *   - Layered specs (`layer`)
 *   - Composite specs (`hconcat`, `vconcat`, `concat` + `columns`)
 *   - Faceted specs (`facet` operator, `encoding.row` / `encoding.column`
 *     shorthand, and wrapped facets via `facet.field` + `columns`)
 *   - Repeated specs (`repeat` row/column arrays or wrapped `repeat: [...]`)
 *
 * Multi-panel specs produce a `Maidr.subplots` grid (one subplot per
 * panel, in visual reading order); MAIDR core then starts in SUBPLOT
 * navigation scope where arrow keys move between panels and Enter drills
 * into one.
 */

import type { ChoroplethDeclaration, MaidrTraceDeclaration, PercentileBandDeclaration, PrCurveDeclaration } from '@type/declaration';
import type {
  AxisConfig,
  AxisFormat,
  BarPoint,
  BoxPoint,
  ChoroplethPoint,
  DumbbellData,
  DumbbellPoint,
  ErrorBarPoint,
  GanttData,
  GanttPoint,
  HeatmapData,
  HistogramPoint,
  LinePoint,
  Maidr,
  MaidrLayer,
  MaidrSubplot,
  PercentileBandPoint,
  PercentileBandQuantile,
  PiePoint,
  PrCurvePoint,
  RugPoint,
  ScatterPoint,
  SegmentedPoint,
  StepDirection,
  ViolinKdePoint,
  WaterfallKind,
  WaterfallPoint,
} from '@type/grammar';
import type { FacetDescriptor, FacetPanelValues, RepeatCellMapping, RepeatDescriptor } from './facets';
import type {
  VegaLiteChannelDef,
  VegaLiteEncoding,
  VegaLiteFilterPredicate,
  VegaLiteSpec,
  VegaLiteToMaidrOptions,
  VegaLiteTransform,
  VegaView,
} from './types';
import { withHeatmapClusters } from '@adapters/shared/heatmapClusters';
import { toSegmentedShares } from '@adapters/shared/normalize';
import { clusterOf } from '@adapters/shared/scatterCluster';
import { readTimesOfDay } from '@adapters/shared/timeOfDay';
import { readDeclarationSlot, resolveFieldRef, warnUnresolvedRef } from '@adapters/shared/traceDeclaration';
import { Orientation, TraceType } from '@type/grammar';
import {
  chunkIntoRows,
  describeFacet,
  describeRepeat,
  facetCellAttrValue,
  facetCellScope,
  recordFacetPanelValues,
  resolveDomainKeys,
  scopeSelector,
  substituteRepeatFields,
} from './facets';
import { compiledName, drawsPathOverlay, markViews, repeatCellName, viewName } from './names';
import { buildLineSelectors, buildSelector, markToCssClass } from './selectors';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * A converted layer kept next to the spec fragment it was built from.
 *
 * `MaidrLayer` intentionally carries no trace of its Vega-Lite origin, but
 * merging sibling line layers needs the source spec to recover each
 * series' name, so the two travel together until the merge is done.
 */
/** How the shared declaration reader names this adapter in its warnings. */
const DECLARATION_ADAPTER = 'Vega-Lite';

interface ConvertedLayer {
  layer: MaidrLayer;
  spec: VegaLiteSpec;
}

/**
 * The fields made by a transform that a layer left out of the chart being
 * converted reads (see {@link calculatedChannelFields}).
 */
const uncalculatedFields = new Set<string>();

/** The layers read with no rows by {@link convertLayerSpec} for reading a transformed field. */
const untransformedLayers = new WeakSet<MaidrLayer>();

/** Whether a layer of the chart being converted has a filter that could not be applied without a view. */
const unappliedFilters = new Set<true>();

/**
 * The temporal fields of the chart being converted whose dates are drawn on
 * the day before the one written (see {@link noteDatesDrawnEarly}), each with
 * its first instant.
 */
const datesDrawnEarly = new Map<string, number>();

/** The specs already warned about dates drawn on the day before, so a chart read again is not. */
const warnedDatesDrawnEarly = new WeakSet<object>();

/**
 * Convert a Vega-Lite spec (and optionally its compiled Vega view) into a
 * MAIDR-compatible schema.
 *
 * @param spec - The Vega-Lite specification object.
 * @param view - Optional compiled Vega view for runtime data extraction.
 * @param options - Optional id / title overrides.
 * @returns A complete {@link Maidr} schema ready for MAIDR consumption.
 */
export function vegaLiteToMaidr(
  spec: VegaLiteSpec,
  view?: VegaView,
  options?: VegaLiteToMaidrOptions,
): Maidr {
  // The fields a chart's left-out layers read are its own: a conversion that
  // throws partway, or one run inside another, keeps none of another's.
  const outer = [...uncalculatedFields];
  const outerFilters = unappliedFilters.size > 0;
  const outerDates = [...datesDrawnEarly];
  uncalculatedFields.clear();
  unappliedFilters.clear();
  datesDrawnEarly.clear();
  try {
    const maidr = convertSpec(spec, view, options);
    warnDatesDrawnEarly(spec);
    return maidr;
  } finally {
    uncalculatedFields.clear();
    outer.forEach(field => uncalculatedFields.add(field));
    unappliedFilters.clear();
    if (outerFilters)
      unappliedFilters.add(true);
    datesDrawnEarly.clear();
    outerDates.forEach(([field, instant]) => datesDrawnEarly.set(field, instant));
  }
}

/**
 * {@link vegaLiteToMaidr}, for one chart.
 *
 * @param spec - The Vega-Lite specification object.
 * @param view - Optional compiled Vega view for runtime data extraction.
 * @param options - Optional id / title overrides.
 * @returns A complete {@link Maidr} schema ready for MAIDR consumption.
 */
function convertSpec(
  spec: VegaLiteSpec,
  view?: VegaView,
  options?: VegaLiteToMaidrOptions,
): Maidr {
  const id = options?.id ?? 'vl-chart';
  const title = options?.title ?? extractTitle(spec);
  const subtitle = extractSubtitle(spec);
  const caption = spec.description;

  const domOrder = options?.domOrder;

  warnCompositeDeclaration(spec);

  // What Vega-Lite names the top-level view, which every name below it is
  // named after (see `names.ts`).
  const name = viewName(spec, '', '');

  // Handle composite views (concat).
  if (spec.hconcat) {
    return buildConcatMaidr(id, title, subtitle, caption, inheritData(spec.hconcat, spec.data), 'horizontal', view, domOrder, undefined, spec.transform, name, spec.config);
  }
  if (spec.vconcat) {
    return buildConcatMaidr(id, title, subtitle, caption, inheritData(spec.vconcat, spec.data), 'vertical', view, domOrder, undefined, spec.transform, name, spec.config);
  }
  if (spec.concat) {
    return buildConcatMaidr(id, title, subtitle, caption, inheritData(spec.concat, spec.data), 'wrap', view, domOrder, spec.columns, spec.transform, name, spec.config);
  }

  // Faceted specs — the `facet` operator (row/column or wrapped) and the
  // `encoding.row` / `encoding.column` shorthand both normalise to the
  // same descriptor.
  const facetDescriptor = describeFacet(spec);
  if (facetDescriptor) {
    // A row-faceted density plot is a ridgeline: the facet is how the
    // curves are offset down the page, not a grid of separate charts.
    // Read as one layer the reader can walk across; anything else falls
    // through to the panel grid.
    const ridgeline = convertRidgelineLayer(spec, facetDescriptor, view);
    if (ridgeline) {
      return buildMaidr(id, title, subtitle, caption, [[{ layers: [ridgeline] }]]);
    }
    return buildFacetMaidr(id, title, subtitle, caption, spec, facetDescriptor, view, domOrder);
  }

  // Repeated specs.
  const repeatDescriptor = describeRepeat(spec);
  if (repeatDescriptor) {
    return buildRepeatMaidr(id, title, subtitle, caption, spec, repeatDescriptor, view, domOrder);
  }

  // Unsupported composite spec shapes — warn and return an empty chart.
  if (spec.facet || spec.repeat || (spec.spec && !spec.mark && !spec.layer)) {
    console.warn('[maidr/vegalite] Unsupported composition shape (facet/repeat without a child "spec", or a bare wrapped "spec").');
    return buildMaidr(id, title, subtitle, caption, [[{ layers: [] }]]);
  }

  // Handle layered specs.
  const isLayered = spec.layer != null && spec.layer.length > 0;
  if (isLayered) {
    // Keep each converted layer paired with the spec it came from: the
    // series names a merge needs live in the spec (color datum, filter,
    // title), not in the converted layer. See `convertLayers`.
    //
    // A layer inherits the parent's `data` unless it brings its own, which
    // is Vega-Lite's own rule and the form every layered example is written
    // in -- `data` once at the top, `layer:` beneath it. Applied here, to
    // the specs themselves, so that every downstream `resolveData` sees it
    // without a parent-data parameter being threaded through each of them.
    //
    // Without it the inline-data fallback looked at a child spec that has
    // no `data` and returned nothing, so a layered chart resolved to empty
    // layers whenever the compiled view could not supply rows -- and every
    // spec-only test of one was asserting against no data at all (#1126).
    // The facet path already did this; the plain layered path did not.
    const layerSpecs = withSharedAxisTitles(inheritData(spec.layer ?? [], spec.data), spec);
    const rawLayers = convertLayers(layerSpecs, spec, view, domOrder, { view: name, scopes: [name], path: [] });

    // Coalesce sibling LINE layers with matching axes into a single
    // multi-series LINE layer. This handles the common Altair case where
    // a multi-series KDE / density plot is compiled into N separate
    // single-line `layer:` objects (one per group) instead of one layer
    // with a `color` encoding. Without coalescing, maidr core sees N
    // independent LINE traces and the user can only navigate within one
    // series at a time.
    const layers = coalesceSiblingLineLayers(rawLayers, spec.encoding);

    return buildMaidr(id, title, subtitle, caption, [[{ layers }]]);
  }

  // Single view. One drawn with a path overlay is a layer of it, named as
  // the top level is, its path keeping the view's name (`markViews`). One
  // whose marks are drawn with no item, every row filtered out, is read as
  // the empty layer it is drawn as, not from its data. Its marks are those
  // of whichever of its names is drawn: every one drawn must be empty.
  const drawn = view === undefined
    ? []
    : markViews(spec, name)
        .map(unit => drawnMarkRows(view, unit, {}))
        .filter((rows): rows is Record<string, unknown>[] => rows !== undefined);
  const unitDrawsNothing = drawn.length > 0 && drawn.every(rows => rows.length === 0);
  const layer = convertLayerSpec(spec, 0, view, undefined, false, domOrder, { view: name, scopes: unitScopes(name, '', []) }, unitDrawsNothing ? [] : undefined);
  if (!layer) {
    return buildMaidr(id, title, subtitle, caption, [[{ layers: [] }]]);
  }
  return buildMaidr(id, title, subtitle, caption, [[{ layers: [layer] }]]);
}

/** The composite a view is a child of, or is drawn inside a child of. */
type Composite = 'concat' | 'facet' | 'repeat';

/**
 * Where a layered spec is drawn, which names its layers' marks and says where
 * their rows are read from.
 */
interface LayerPlace {
  /** Its compiled name (see `names.ts`), which its layers are named after. */
  view: string;
  /**
   * The compiled names of the views whose scales its layers can read, from its
   * own out to the top level: Vega-Lite names a scale after the view that owns
   * it, the outermost one sharing it.
   */
  scopes: readonly string[];
  /**
   * The repeated cell it is drawn in, whose name Vega-Lite puts before the name
   * a layer declares for itself (`child__column_p50_p5_95_marks`).
   */
  cell?: string;
  /** The composite it is a child of, or is drawn inside a child of. */
  composite?: Composite;
  /** The layer indices from that child down to the spec, outermost first. */
  path: number[];
  /** A facet panel's scope, which the selectors are read inside. */
  cellScope?: string;
  /** A facet panel's values, which pick its rows out of the marks every panel draws. */
  cellFilters?: Array<[field: string, key: string]>;
  /** The compiled name of the group whose items are the facet's panels. */
  cellGroup?: string;
  /** A layer's rows, where the caller has read them for it: a facet panel's. */
  rowsOf?: (index: number) => Record<string, unknown>[];
  /** The index a layer's dataset is guessed by, where it is not its own: a concat's or a repeat's running count. */
  dataIndexOf?: (index: number) => number;
}

/**
 * Where a unit view is drawn: the name Vega-Lite compiles it under, the views
 * around it, and the facet panel it is read in.
 */
interface UnitPlace {
  /** Its compiled name (see `names.ts`), which names its marks. */
  view: string;
  /** The compiled names of the views whose scales it can read, its own first. */
  scopes: readonly string[];
  /** The composite it is a child of, or is drawn inside a child of. */
  composite?: Composite;
  /** Whether it is a layer of a layer. */
  nested?: boolean;
  /** The repeated cell it is drawn in, which names the path a declared name overlays (see `markViews`). */
  cell?: string;
  /** A facet panel's scope, which the selectors are read inside. */
  cellScope?: string;
  /** A facet panel's values, which pick its rows out of the marks every panel draws. */
  cellFilters?: Array<[field: string, key: string]>;
  /** The compiled name of the group whose items are the facet's panels. */
  cellGroup?: string;
}

/**
 * The views whose scales a unit view can read: its own, the layer a path
 * overlay draws it as, which is named as an undeclared view would be (see
 * `markViews`), and the views around it.
 *
 * @param view - The view's compiled name
 * @param given - The name its parent gives it
 * @param around - The views around it, innermost first
 * @returns Their compiled names, each once
 */
function unitScopes(view: string, given: string, around: readonly string[]): string[] {
  return [...new Set([view, given, ...around])];
}

/**
 * The compiled name of a layer of a layered spec (see `names.ts`).
 *
 * @param specs - The layered spec's children
 * @param index - The layer's position among them
 * @param place - Where the layered spec is drawn
 * @returns The layer's compiled name
 */
function layerName(specs: VegaLiteSpec[], index: number, place: LayerPlace): string {
  return viewName(specs[index], place.view, `layer_${index}`, place.cell);
}

/**
 * Where a layer of a layered spec is drawn, read as a unit view.
 *
 * @param specs - The layered spec's children
 * @param index - The layer's position among them
 * @param place - Where the layered spec is drawn
 * @returns The layer's place
 */
function layerUnitPlace(specs: VegaLiteSpec[], index: number, place: LayerPlace): UnitPlace {
  const name = layerName(specs, index, place);
  return {
    view: name,
    scopes: unitScopes(name, compiledName(place.view, `layer_${index}`), place.scopes),
    composite: place.composite,
    nested: place.path.length > 0,
    cell: place.cell,
    cellScope: place.cellScope,
    cellFilters: place.cellFilters,
    cellGroup: place.cellGroup,
  };
}

/**
 * Rows narrowed to a facet panel's, by the facet values each carries: rows
 * read from a spec's own data, which holds them, rather than drawn ones.
 *
 * @param rows - Rows of every panel
 * @param place - Where the spec is drawn
 * @returns The panel's rows, or all of them outside a facet
 */
function inPanel(rows: Record<string, unknown>[], place: LayerPlace): Record<string, unknown>[] {
  const filters = place.cellFilters;
  if (!filters)
    return rows;
  return rows.filter(row => filters.every(([field, key]) => String(row[field]) === key));
}

/**
 * A selector read inside a facet panel, when the spec is drawn in one.
 *
 * @param selector - The selector
 * @param place - Where the spec is drawn
 * @returns The selector, scoped to the panel
 */
function inPanelScope(selector: string, place: LayerPlace): string {
  return place.cellScope ? scopeSelector(selector, place.cellScope) : selector;
}

/**
 * The rows a unit view's marks are drawn from, wherever their layered spec
 * sits: the mark dataset a top-level spec's marks have, or the scenegraph,
 * where a composite child draws its marks inside its group. In a facet, those
 * drawn inside the panel's cell (see `resolveSceneMarkData`).
 *
 * Marks drawn with no item give no rows: a filter of the layer's own, or one
 * that waits for a selection, leaves it nothing to draw. Their rows are read
 * from the scenegraph, which holds the marks once the view has run.
 *
 * @param view - The compiled view
 * @param unit - The unit view's compiled name
 * @param place - Where its layered spec is drawn
 * @returns The rows in drawn order, none when its marks are drawn with no
 * item, or `undefined` when no such marks are drawn
 */
function drawnMarkRows(
  view: VegaView,
  unit: string,
  place: Pick<LayerPlace, 'cellFilters' | 'cellGroup'>,
): Record<string, unknown>[] | undefined {
  if (place.cellFilters)
    return resolveSceneMarkData(view, unit, place.cellFilters, place.cellGroup);
  return resolveMarkItemData(view, compiledName(unit, 'marks')) ?? resolveSceneMarkData(view, unit, undefined, undefined, true);
}

/**
 * The rows a layer of a pair is read from: those its marks are drawn from,
 * else its guessed pipeline's, or without a view its own data, narrowed to a
 * facet panel's.
 *
 * Marks drawn with no item leave the layer no rows: in a facet's panel, the
 * layer's own filter keeps it out of the panel; anywhere, a filter leaves it
 * nothing to draw, as one waiting for a selection does until something is
 * selected. Reading its data instead read rows the chart does not draw.
 *
 * @param spec - The layer
 * @param index - Its position among its siblings
 * @param view - The compiled view, when bound
 * @param unit - The compiled name of the unit view its marks are drawn as
 * @param place - Where its layered spec is drawn
 * @param requiredFields - The columns the rows must carry, if any
 * @returns The rows
 */
function pairedLayerRows(
  spec: VegaLiteSpec,
  index: number,
  view: VegaView | undefined,
  unit: string,
  place: LayerPlace,
  requiredFields?: readonly string[],
): Record<string, unknown>[] {
  const drawn = view ? drawnMarkRows(view, unit, place) : undefined;
  if (drawn?.length === 0)
    return drawn;
  if (drawn && drawn.length > 0 && rowsCarryFields(drawn, requiredFields))
    return drawn;
  return inPanel(resolveData(spec, index, view, undefined, requiredFields), place);
}

/**
 * Read the layers of a layered spec, wherever it is drawn: at the top level,
 * as a layer of another, or as a concat child, a facet's panels or a repeated
 * cell.
 *
 * Two layers at a time first: a lollipop and a dumbbell are each drawn as a
 * segment layer plus a dot layer, and an interquartile band as an `errorband`
 * plus its median's line, and neither half is the chart. Converting them
 * separately dropped the segment (a `rule` resolves to no trace type at all)
 * and announced the dots as a scatter. A declared fan chart takes its band
 * layers with it wherever they sit, so the fans are settled before any layer
 * is converted. A `text` layer written over the mark it labels gives that
 * mark its names (`labelOverlays`). A layer that is itself a layered spec is
 * read as the layers it draws (`convertNestedLayers`).
 *
 * Each of these was read among a top-level spec's layers alone, so a
 * lollipop in a concat child, a facet's panels or a nested layer was read as
 * its dots, a dumbbell as a line of `NaN`s beside them, and a median band as
 * an error bar beside a line.
 *
 * @param layerSpecs - The layered spec's children, with its data inherited
 * @param parent - The layered spec: the encoding and transforms of every
 * spec above its layers, merged
 * @param parent.encoding - The encoding its layers inherit
 * @param parent.transform - The transforms that run before its layers' own
 * @param view - The compiled view, when bound
 * @param domOrder - A caller-supplied DOM order for segmented layers
 * @param place - Where the spec is drawn
 * @returns Its layers, each paired with the spec it was read from
 */
function convertLayers(
  layerSpecs: VegaLiteSpec[],
  parent: { encoding?: VegaLiteEncoding; transform?: VegaLiteTransform[] },
  view: VegaView | undefined,
  domOrder: 'series-major' | 'subject-major' | undefined,
  place: LayerPlace,
): ConvertedLayer[] {
  const idOf = (i: number): string => [...place.path, i].join('_');
  // Which `text` layers label another, and what each labelled layer should
  // be told to call its points. Computed once, before conversion, because
  // a layer has to know its names while its data is being read.
  const overlays = labelOverlays(layerSpecs, parent.encoding);
  const fans = convertDeclaredFans(layerSpecs, view, parent.encoding, place);
  const fanBands = new Set([...fans.values()].flatMap(fan => fan.bands));
  // Outside a facet, a layer whose marks are drawn with no item -- a filter
  // left it nothing, or waits for a selection -- is left out while another
  // layer draws something, where its data was read as points the chart does
  // not draw. When none draws anything, every layer is kept, empty, so the
  // chart is still bound and says it has no data.
  const drawsNothing = (i: number): boolean => !place.cellFilters && view !== undefined && !layerSpecs[i].layer
    && drawnMarkRows(view, layerUnitPlace(layerSpecs, i, place).view, place)?.length === 0;
  const empty = layerSpecs.map((_, i) => drawsNothing(i));
  const noneDrawn = empty.length > 0 && empty.every(Boolean);
  const rawLayers: ConvertedLayer[] = [];
  const pushed = (layer: MaidrLayer, i: number): void => {
    layer.id = idOf(i);
    rawLayers.push({ layer, spec: layerSpecs[i] });
  };
  for (let i = 0; i < layerSpecs.length;) {
    if (layerSpecs[i].layer) {
      rawLayers.push(...convertNestedLayers(layerSpecs[i], layerName(layerSpecs, i, place), [...place.path, i], view, parent.encoding, parent.transform, domOrder, place));
      i += 1;
      continue;
    }
    const fan = fans.get(i);
    if (fan) {
      pushed(fan.layer, i);
      i += 1;
      continue;
    }
    if (fanBands.has(i)) {
      i += 1;
      continue;
    }
    const band = convertMedianBand(layerSpecs, i, view, parent.encoding, place);
    if (band) {
      pushed(band, i);
      i += 2;
      continue;
    }
    // A pair reading a transformed field without a view is read layer by
    // layer, which leaves out the layers that read it.
    const paired = !view && (readsTransformedField(layerSpecs[i], parent) || readsTransformedField(layerSpecs[i + 1], parent))
      ? null
      : convertPairedLayers(layerSpecs, i, view, parent.encoding, place);
    if (paired) {
      pushed(paired, i);
      i += 2;
      continue;
    }
    if (overlays.claimed.has(i)) {
      i += 1;
      continue;
    }
    // A labelled layer is converted carrying the `text` channel of the
    // layer that labels it, which is all `extractScatterData` needs to
    // fill `ScatterPoint.label` -- the same field a standalone `text`
    // mark fills, reached the same way.
    const named = overlays.names.get(i);
    const layerSpec = named === undefined
      ? layerSpecs[i]
      : { ...layerSpecs[i], encoding: { ...layerSpecs[i].encoding, text: named } };
    // A facet panel's layer is read from the panel's rows: those its caller
    // read for it, or, for a layer of a nested layer, those its marks are
    // drawn from inside the panel's cell. A layer with none in the panel is
    // left out of it, since a layer of no points cannot be read. Outside a
    // facet, one that draws nothing is left out or read empty (`empty`).
    const unit = layerUnitPlace(layerSpecs, i, place);
    let rows = place.rowsOf?.(i);
    if (!rows && place.cellFilters) {
      const drawn = view ? panelMarkRows(view, unit.view, place.cellFilters, place.cellGroup) : undefined;
      rows = drawn ?? inPanel(resolveData(layerSpecs[i], i), place);
    }
    if (empty[i] && noneDrawn) {
      rows = [];
    } else if (rows?.length === 0 || empty[i]) {
      i += 1;
      continue;
    }
    const layer = convertLayerSpec(
      layerSpec,
      place.dataIndexOf?.(i) ?? i,
      view,
      parent.encoding,
      true,
      domOrder,
      unit,
      rows,
      parent.transform,
    );
    if (layer) {
      layer.id = idOf(i);
      rawLayers.push({ layer, spec: layerSpecs[i] });
    }
    i += 1;
  }
  // A layer reading a field a transform makes, converted without a view, is
  // left out beside layers that read; where every layer is such, they stay,
  // empty, as a chart whose filter leaves it nothing does, so that the chart
  // still says it has no data rather than nothing at all.
  const read = rawLayers.filter(({ layer }) => !untransformedLayers.has(layer));
  return read.length > 0 ? read : rawLayers;
}

/**
 * Read a layer that is itself a layered spec as the layers it draws.
 *
 * Vega-Lite draws the children of such a layer as marks of their own, named
 * after it: the children of layer `i` are `layer_<i>_layer_<j>_marks`, theirs
 * `layer_<i>_layer_<j>_layer_<k>_marks`, after the name of the composite
 * child it is a layer of, if any: `concat_0_layer_<i>_layer_<j>_marks`,
 * `child_layer_<i>_layer_<j>_marks` in every panel of a facet. A layer that
 * declares a name names its children after that alone (`inner_layer_<j>_marks`).
 * Read as one layer it has no mark, so it was dropped with every mark under
 * it, and `alt.layer(bars + labels, rule)` was read as its rule alone, which
 * reads as nothing.
 *
 * Its children are read as a layered spec's are (`convertLayers`), under its
 * name and with the encoding and transforms of every layer above it.
 *
 * @param nested - The layered spec, a layer of its parent
 * @param name - Its compiled name
 * @param path - The layer indices leading to it, outermost first
 * @param view - The compiled view, when bound
 * @param parentEncoding - The encoding of the layers above it, merged
 * @param parentTransform - The transforms of the layers above it, outermost first
 * @param domOrder - A caller-supplied DOM order for segmented layers
 * @param place - Where its parent is drawn
 * @returns Its layers, each paired with the spec it was read from
 */
function convertNestedLayers(
  nested: VegaLiteSpec,
  name: string,
  path: number[],
  view: VegaView | undefined,
  parentEncoding: VegaLiteEncoding | undefined,
  parentTransform: VegaLiteTransform[] | undefined,
  domOrder: 'series-major' | 'subject-major' | undefined,
  place: LayerPlace,
): ConvertedLayer[] {
  // A declaration on the layered node names none of the layers under it, as
  // on any composite.
  warnCompositeDeclaration(nested);
  const encoding = { ...parentEncoding, ...nested.encoding };
  const transform = [...(parentTransform ?? []), ...(nested.transform ?? [])];
  const children = withSharedAxisTitles(inheritData(nested.layer ?? [], nested.data), { ...nested, encoding });
  return convertLayers(children, { encoding, transform }, view, domOrder, {
    view: name,
    scopes: [name, ...place.scopes],
    cell: place.cell,
    composite: place.composite,
    path,
    cellScope: place.cellScope,
    cellFilters: place.cellFilters,
    cellGroup: place.cellGroup,
  });
}

/**
 * Give a layered chart's layers the title their shared axes are drawn with,
 * where they do not title the axis themselves.
 *
 * The layers share their x and y axes unless `resolve` makes one independent,
 * and Vega-Lite draws a shared axis once, titled by merging the layers' own:
 * a `title` written on the channel beats one derived from its field, and two
 * written ones are joined with ", " (vega-lite 5.23, `mergeTitleComponent`).
 * Each layer was read for its own channel alone, so a layer that left the
 * title to a sibling was announced under its field's name: py-maidr's Altair
 * bar + line chart titles the bars' x "X values" and not the line's, and the
 * line was read as "x is 1" under an axis drawn "X values".
 *
 * An empty title gives way to a written one as a missing one does, but a
 * layer that writes the title away with `null` -- Altair's `title=None` --
 * has the shared axis drawn with no title at all, so then no layer is given
 * one and each is read as before.
 *
 * @param layers - The layered spec's children
 * @param parent - The layered spec, whose encoding they inherit
 * @returns The children, each untitled shared channel titled as drawn
 */
function withSharedAxisTitles(layers: VegaLiteSpec[], parent: VegaLiteSpec): VegaLiteSpec[] {
  let titled = layers;
  for (const channel of ['x', 'y'] as const) {
    if (parent.resolve?.axis?.[channel] === 'independent'
      || parent.resolve?.scale?.[channel] === 'independent') {
      continue;
    }
    const channelOf = (layer: VegaLiteSpec): VegaLiteChannelDef | undefined =>
      layer.encoding?.[channel] ?? parent.encoding?.[channel];
    if (titled.some(layer => writesTitleAway(channelOf(layer))))
      continue;
    const written = titled
      .map(layer => authoredLabel(channelOf(layer)))
      .filter((title): title is string => typeof title === 'string' && title !== '');
    if (written.length === 0)
      continue;
    const drawn = [...new Set(written)].join(', ');
    titled = titled.map((layer) => {
      const own = channelOf(layer);
      if (!own || authoredLabel(own))
        return layer;
      // `axis.title` is read before `title`, so an empty one is titled too.
      const titledOwn = own.axis
        ? { ...own, title: drawn, axis: { ...own.axis, title: drawn } }
        : { ...own, title: drawn };
      return { ...layer, encoding: { ...layer.encoding, [channel]: titledOwn } };
    });
  }
  return titled;
}

/**
 * Whether a channel writes its axis title away: `title: null`, or
 * `axis: { title: null }`.
 *
 * @param channel - The channel, when the layer has one
 * @returns Whether its title is written as `null`
 */
function writesTitleAway(channel: VegaLiteChannelDef | undefined): boolean {
  const written = channel as { title?: unknown; axis?: { title?: unknown } | null } | undefined;
  return written?.title === null || written?.axis?.title === null;
}

/**
 * Merge runs of consecutive LINE layers whose axes describe the same
 * coordinate space (matching x and y labels) into a single multi-series
 * LINE layer.
 *
 * Why: Altair compiles `transform_density` + multi-group encodings into
 * separate `layer:` objects — one mark per group — instead of using a
 * `color` encoding. The downstream maidr LineTrace expects a 2D
 * `LinePoint[][]` (one inner array per series); leaving each group as
 * its own layer makes navigation jump between traces and breaks the
 * single-plot mental model.
 *
 * Layers that don't satisfy the merge predicate (different mark types,
 * different axes, only one in the run) pass through unchanged. SCATTER +
 * LINE pairs (linreplot) are NOT collapsed because the SCATTER mark is
 * not LINE-typed and the predicate skips it.
 */
function coalesceSiblingLineLayers(
  entries: ConvertedLayer[],
  parentEncoding?: VegaLiteEncoding,
): MaidrLayer[] {
  if (entries.length < 2)
    return entries.map(e => e.layer);

  const out: MaidrLayer[] = [];
  let i = 0;

  while (i < entries.length) {
    const current = entries[i];

    // Unstacked areas join the same run: sibling `mark_area()` layers are
    // independent bands over shared axes, exactly the case this merge exists
    // for. The stacked variants are deliberately excluded — Vega-Lite stacks
    // within one mark, never across `alt.layer(...)`, so a run of them would
    // not be one stack and merging would invent a total that is not drawn.
    // Precision-recall curves too: `alt.layer` of one curve per classifier
    // is the same chart as one curve per colour, and only same-typed layers
    // ever join a run, so a curve never merges into a plain line.
    if (current.layer.type !== TraceType.LINE
      && current.layer.type !== TraceType.STEP
      && current.layer.type !== TraceType.AREA
      && current.layer.type !== TraceType.PR_CURVE) {
      out.push(current.layer);
      i += 1;
      continue;
    }

    // Walk forward gathering consecutive line-family layers whose axes match.
    // A step layer only joins a run of steps that jump the same way: the
    // merged layer announces one convention, so a run mixing two would
    // describe one of them wrongly.
    const run: ConvertedLayer[] = [current];
    let j = i + 1;
    const joins = (next: MaidrLayer): boolean => next.type === current.layer.type
      || (next.type === TraceType.LINE && declaredPrCurveMerges(current.spec));
    while (j < entries.length && joins(entries[j].layer)
      && entries[j].layer.stepDirection === current.layer.stepDirection
      && axesAreCompatible(current.layer.axes, entries[j].layer.axes)) {
      run.push(entries[j]);
      j += 1;
    }

    if (run.length === 1) {
      out.push(current.layer);
    } else {
      out.push(mergeLineLayers(run, parentEncoding));
    }
    i = j;
  }

  return out;
}

/**
 * Whether a layer declared a precision-recall figure that takes in the plain
 * lines layered after it as further curves.
 *
 * The block's `merge` defaults on, as every adapter reading it does: the
 * curves of one figure are read against each other, and a curve layered in
 * without a block of its own is still one of them. It borrows nothing from
 * the block: its points are a line's, without a threshold or a baseline.
 *
 * @param spec - The layer's spec
 * @returns True when following line layers join its run
 */
function declaredPrCurveMerges(spec: VegaLiteSpec): boolean {
  const declared = spec.usermeta?.maidr;
  return declared?.type === TraceType.PR_CURVE && declared.merge !== false;
}

function axesAreCompatible(
  a: MaidrLayer['axes'] | undefined,
  b: MaidrLayer['axes'] | undefined,
): boolean {
  if (!a || !b)
    return false;
  const ax = a.x?.label;
  const ay = a.y?.label;
  const bx = b.x?.label;
  const by = b.y?.label;
  return ax === bx && ay === by;
}

/**
 * True when a point's `z` actually identifies a series.
 *
 * Empty counts as unnamed, not named. `extractLineData` keys its groups on
 * `String(row[colorField] ?? '')`, so a layer whose rows lack the colour
 * field — common when a `color` encoding is hoisted onto a layered parent —
 * yields `z: ''`. Treating that as a real name would both block the merge
 * from filling it and let the layer vouch for a dimension it isn't in.
 */
function hasSeriesName(z: string | undefined): boolean {
  return z !== undefined && z !== '';
}

function mergeLineLayers(
  run: ConvertedLayer[],
  parentEncoding?: VegaLiteEncoding,
): MaidrLayer {
  // Each input layer's `data` is already `LinePoint[][]` with exactly
  // one inner series (because per-layer single-line extraction returns
  // `[pts]`). Flatten by concatenating those inner arrays so the merged
  // layer ends up as `[layer0_series, layer1_series, ...]`.
  const mergedData: LinePoint[][] = [];
  const mergedSelectors: string[] = [];
  let named = false;
  // Every sub-layer's answer, `undefined` included — see the z-axis
  // decision below, which requires unanimity.
  const dimensionLabels = new Set<string | undefined>();

  for (const { layer, spec } of run) {
    const encoding: VegaLiteEncoding = { ...parentEncoding, ...spec.encoding };
    // Name the series this sub-layer contributes. Layers extracted via a
    // `color`/`fill` *field* already carry a per-point `z`; those keep it
    // and only anonymous points are filled in, so a run that mixes both
    // shapes never has a derived name overwrite a real one.
    const seriesName = resolveLayerSeriesName(spec, encoding);
    const dimensionLabel = resolveSeriesDimensionLabel(spec, encoding, seriesName);
    let everySeriesNamed = true;
    let contributedSeries = false;

    if (Array.isArray(layer.data)) {
      for (const series of layer.data as LinePoint[][]) {
        contributedSeries = true;
        const points = seriesName === undefined
          ? series
          : series.map(point =>
              hasSeriesName(point.z) ? point : { ...point, z: seriesName },
            );
        if (hasSeriesName(points[0]?.z)) {
          named = true;
        } else {
          everySeriesNamed = false;
        }
        mergedData.push(points);
      }
    }
    // Only sub-layers that actually contributed a series get a vote.
    //
    // A colour-encoded layer whose dataset resolves empty produces no
    // series at all — `extractLineData` returns `[...groups.values()]`,
    // which is `[]` for zero rows — and a layer that drew nothing has no
    // stake in what the run's dimension is. Letting it vote would decide
    // the z axis on a layer the user never encounters.
    //
    // Among layers that did contribute: one that still yields an unnamed
    // series cannot vouch for the dimension either, so it abstains, which
    // the unanimity check below treats as disagreement. Without that, a
    // layer inheriting a `color` *field* from the parent reports that
    // field as the dimension even when its own rows lack it and its
    // series came out blank.
    if (contributedSeries)
      dimensionLabels.add(everySeriesNamed ? dimensionLabel : undefined);
    if (Array.isArray(layer.selectors)) {
      for (const sel of layer.selectors as string[]) {
        mergedSelectors.push(sel);
      }
    } else if (typeof layer.selectors === 'string') {
      mergedSelectors.push(layer.selectors);
    }
  }

  const merged: MaidrLayer = {
    ...run[0].layer,
    selectors: mergedSelectors,
    data: mergedData,
  };

  // Only advertise a z axis once the merge produced names AND every
  // sub-layer agrees on the same dimension. A label is a claim about all
  // the merged series at once, so one dissenting sub-layer invalidates it:
  // whether it names a *different* dimension or none at all, its series do
  // not belong to the dimension the others describe, and titling the axis
  // would mislabel them. Without a label, LineTrace's own "Group" default
  // reads better than a fabricated axis title.
  //
  // The first sub-layer's own z axis came along with the spread above, and it
  // names that sub-layer's colour field alone, so it gives way to this
  // decision either way.
  const [dimensionLabel] = [...dimensionLabels];
  const mergedAxes = { ...merged.axes };
  delete mergedAxes.z;
  if (named && dimensionLabels.size === 1 && dimensionLabel) {
    mergedAxes.z = { label: dimensionLabel };
  }
  merged.axes = mergedAxes;

  return merged;
}

/**
 * Matches a filter expression that is a single equality test against one
 * `datum` field, e.g. `(datum.species === 'Adelie')`,
 * `datum['Origin'] == "Europe"`, `(datum.year === 2020)` or
 * `(datum.flag === true)`.
 *
 * The right-hand side may be a quoted string, a number, or a boolean —
 * Altair emits all three unquoted-as-appropriate for
 * `transform_filter(alt.datum.f == v)`, so restricting this to strings
 * would silently drop names from every numerically grouped chart.
 *
 * Each quoted form is spelled out separately (`'([^']*)'` / `"([^"]*)"`)
 * rather than sharing a backreferenced delimiter with a lazy body. A lazy
 * `(.*?)` only has to reach *a* matching quote before the end anchor, so it
 * happily swallows an operator: `datum.a === 'x' && datum.b === 'y'` parsed
 * as the single value `x' && datum.b === 'y`. Excluding the delimiter from
 * the body makes the match stop at the closing quote, so a compound
 * predicate fails outright — while a value containing the *other* quote
 * character still parses, which is how Altair escapes.
 *
 * Deliberately anchored and deliberately narrow otherwise: anything with a
 * boolean operator, a comparison other than equality, or a non-literal
 * right-hand side fails to match and yields no name. A compound predicate
 * does not describe a single named series, so guessing one would mislabel
 * the line.
 *
 * Note this pattern is coupled to how Altair stringifies
 * `transform_filter` today. If a future version changes its spacing,
 * quoting, or parenthesisation, this stops matching and layers simply go
 * unnamed — the pre-PR behaviour, not a break. That degradation is silent
 * by design, which also means no test here will catch it: the fixtures are
 * frozen captures, so confirming continued support means re-capturing them
 * against a newer Altair rather than trusting a green suite.
 */
const SINGLE_EQUALITY_FILTER
  = /^datum(?:\.([A-Z_$][\w$]*)|\[(['"])([^'"]*)\2\])\s*===?\s*(?:'([^']*)'|"([^"]*)"|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|(true|false))$/i;

/**
 * Remove one *balanced* pair of wrapping parentheses, which is how Altair
 * emits its filter expressions (`(datum.species === 'Adelie')`).
 *
 * An expression containing any further parenthesis is returned untouched,
 * so it fails {@link SINGLE_EQUALITY_FILTER} and yields no name. That keeps
 * unbalanced or compound input — `(datum.f === 'v'`, `(a) === (b)` — out,
 * rather than letting independently-optional parens in the pattern accept it.
 */
function stripBalancedOuterParens(expression: string): string {
  const trimmed = expression.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')'))
    return trimmed;
  const inner = trimmed.slice(1, -1);
  if (inner.includes('(') || inner.includes(')'))
    return trimmed;
  return inner.trim();
}

/**
 * Read a layer's `filter` transform, but only when it declares exactly one.
 *
 * A layer narrowed by several filters (say `site` *and* `year`) is not
 * identified by any one of them: two layers agreeing on `site` but
 * differing on `year` would both resolve to the same name and collide
 * under one misleading label. Both the predicate-object and the
 * expression-string forms go through this gate so neither can name a
 * compound-filtered layer.
 *
 * Non-`filter` transforms (`density`, `aggregate`, …) are not counted —
 * they narrow nothing and routinely sit alongside a filter.
 *
 * @returns The sole filter, or `undefined` when the layer declares none
 * or more than one.
 */
function getSoleFilterTransform(
  spec: VegaLiteSpec,
): string | VegaLiteFilterPredicate | undefined {
  if (!Array.isArray(spec.transform))
    return undefined;
  const filters = spec.transform
    .map(t => t?.filter)
    .filter((f): f is string | VegaLiteFilterPredicate => f !== undefined);
  return filters.length === 1 ? filters[0] : undefined;
}

/**
 * Parse `datum.<field> === '<value>'` into its field and value.
 *
 * @returns The parsed pair, or `undefined` when the expression is not a
 * lone equality test.
 */
function parseSingleEqualityFilter(
  expression: string,
): { field: string; value: string } | undefined {
  const match = SINGLE_EQUALITY_FILTER.exec(stripBalancedOuterParens(expression));
  if (!match)
    return undefined;
  const field = match[1] ?? match[3];
  // Exactly one right-hand alternative matches; the rest are undefined.
  const value = match[4] ?? match[5] ?? match[6] ?? match[7];
  // An empty literal names nothing — `z: ''` would read as a real group
  // downstream while displaying as blank.
  if (!field || !value)
    return undefined;
  return { field, value };
}

/**
 * Resolve the display name of the series drawn by one layer of a layered
 * spec, so a merge can label it.
 *
 * Sources, most explicit first:
 *  1. `encoding.color.datum` / `encoding.fill.datum` — the constant
 *     Vega-Lite binds to a layer purely to name it in the legend.
 *  2. A `filter` transform's `{field, equal}` predicate — the value the
 *     layer was narrowed to.
 *  3. The layer's own `title`.
 *  4. A `filter` transform written as a lone `datum.f === 'v'` expression,
 *     which is what Altair emits for `transform_filter(alt.datum.f == v)`.
 *
 * @returns The series name, or `undefined` when the spec names it nowhere.
 * Callers must leave `z` unset in that case: an invented name is worse
 * than none, because it reads as authoritative to a screen reader user.
 */
function resolveLayerSeriesName(
  spec: VegaLiteSpec,
  encoding: VegaLiteEncoding,
): string | undefined {
  const datum = encoding.color?.datum ?? encoding.fill?.datum;
  if (datum != null && String(datum).length > 0)
    return String(datum);

  const filter = getSoleFilterTransform(spec);

  // `!= null` keeps a legitimate `0` / `false`; the length check drops an
  // empty one, matching the `datum` branch above. An empty name would be
  // stamped onto every point and then render blank.
  if (typeof filter === 'object' && filter.equal != null
    && String(filter.equal).length > 0) {
    return String(filter.equal);
  }

  const title = titleText(textOf(spec.title));
  if (title)
    return title;

  if (typeof filter === 'string') {
    const parsed = parseSingleEqualityFilter(filter);
    if (parsed)
      return parsed.value;
  }

  return undefined;
}

/**
 * Resolve the label of the *dimension* the merged series vary along —
 * the z-axis title, e.g. `"species"` for per-species density curves.
 *
 * Distinct from {@link resolveLayerSeriesName}, which names one series.
 * The two must stay correlated: a label is a claim that the names are
 * values of* that dimension. A colour channel always qualifies, since
 * whatever it holds is what the names came from. A filter only qualifies
 * when it narrowed the layer to the very value the name reports —
 * otherwise a layer titled `Trend A` and filtered on `site` would be
 * announced as site `Trend A`, which the spec never says.
 *
 * @param spec - The layer's own spec fragment.
 * @param encoding - The layer's encoding, merged with any parent's.
 * @param seriesName - The name {@link resolveLayerSeriesName} resolved for
 * this layer, used to confirm a filter actually produced it.
 * @returns The dimension label, or `undefined` when the spec does not say.
 */
function resolveSeriesDimensionLabel(
  spec: VegaLiteSpec,
  encoding: VegaLiteEncoding,
  seriesName: string | undefined,
): string | undefined {
  const channel = encoding.color ?? encoding.fill;
  // `||`, not `??`: an explicitly empty title should fall back to the
  // field name rather than discard it and drop through to the filter.
  const channelLabel = channel?.title || channel?.field;
  if (channelLabel)
    return channelLabel;

  if (seriesName === undefined)
    return undefined;

  const filter = getSoleFilterTransform(spec);
  if (typeof filter === 'object' && filter.equal != null && filter.field)
    return String(filter.equal) === seriesName ? filter.field : undefined;
  if (typeof filter === 'string') {
    const parsed = parseSingleEqualityFilter(filter);
    if (parsed)
      return parsed.value === seriesName ? parsed.field : undefined;
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// Maidr / metadata helpers
// ---------------------------------------------------------------------------

function buildMaidr(
  id: string,
  title: string,
  subtitle: string | undefined,
  caption: string | undefined,
  subplots: MaidrSubplot[][],
): Maidr {
  for (const row of subplots) {
    for (const subplot of row)
      subplot.layers = subplot.layers.map(readTemporalAxes);
  }
  warnUnplacedColourGroups(subplots);
  warnUncalculatedFields();
  warnUnappliedFilters();
  warnUnoutlinedBands(subplots);
  // Instants less than a day apart are told apart by their time of day.
  const maidr: Maidr = { id, title, subplots: readTimesOfDay(subplots) };
  if (subtitle)
    maidr.subtitle = subtitle;
  if (caption)
    maidr.caption = caption;
  return maidr;
}

/**
 * The text a title is drawn with, as a reader hears it: a string as written,
 * a multi-line title -- an array of lines -- with its lines joined by a
 * space. A line drawn blank, empty or only whitespace, is left out, and an
 * all-blank title reads as no text.
 *
 * @param text - A title, a title's `text` or `subtitle`, or a header title
 * @returns The text, or `undefined` for anything else, such as an expression
 */
function titleText(text: unknown): string | undefined {
  if (typeof text === 'string')
    return text.trim();
  if (Array.isArray(text)) {
    // A line is a string, as Vega-Lite's `isText` reads one; anything else
    // in the array has no text to read.
    return text
      .filter((line): line is string => typeof line === 'string')
      .map(line => line.trim())
      .filter(line => line !== '')
      .join(' ');
  }
  return undefined;
}

/**
 * A title's `text`: the title itself when it is written as text alone.
 *
 * Vega-Lite reads an array as lines of text only when its first entry is a
 * string (`isText`). Any other array, an empty one among them, is read as a
 * title object with no text, which a layered spec then passes over for its
 * layers' titles.
 *
 * @param title - A spec node's `title`
 * @returns What the title's text is written as
 */
function textOf(title: VegaLiteSpec['title']): unknown {
  if (Array.isArray(title))
    return typeof title[0] === 'string' ? title : undefined;
  return typeof title === 'object' && title !== null ? title.text : title;
}

/**
 * The spec node whose title the chart draws.
 *
 * A layered spec without a title of its own draws the first title among its
 * layers, depth first -- Vega-Lite's `LayerModel.assembleTitle`. Altair writes
 * its charts that way: `heatmap + text` keeps the `.properties(title=...)` of
 * the heatmap on `layer[0]` and gives the composite none, so reading the top
 * level alone announced the drawn title as 'Vega-Lite Chart'.
 *
 * A node has a title of its own only when its title has text, as
 * `Model.assembleTitle` draws one: a title of `{ text: '', subtitle }` is
 * drawn as nothing, its subtitle with it, and a layer's title is drawn in its
 * place.
 *
 * @param spec - The spec, or a layer of it
 * @returns The node carrying the drawn title, or `undefined` when none does
 */
function titledNode(spec: VegaLiteSpec): VegaLiteSpec | undefined {
  if (textOf(spec.title))
    return spec;
  for (const layer of spec.layer ?? []) {
    const titled = titledNode(layer);
    if (titled)
      return titled;
  }
  return undefined;
}

/**
 * The title a spec is drawn with, when it is drawn with one.
 *
 * @param spec - The spec, a layer of it, or a composite's child
 * @returns The text of the title {@link titledNode} finds, or `undefined`
 */
function drawnTitle(spec: VegaLiteSpec): string | undefined {
  const node = titledNode(spec);
  return node ? titleText(textOf(node.title)) || undefined : undefined;
}

function extractTitle(spec: VegaLiteSpec): string {
  return drawnTitle(spec) ?? 'Vega-Lite Chart';
}

function extractSubtitle(spec: VegaLiteSpec): string | undefined {
  const title = titledNode(spec)?.title;
  if (typeof title !== 'object' || title === null || Array.isArray(title))
    return undefined;
  return titleText(title.subtitle) || undefined;
}

function getMarkType(spec: VegaLiteSpec): string | null {
  if (!spec.mark)
    return null;
  return typeof spec.mark === 'string' ? spec.mark : spec.mark.type;
}

/**
 * Where each stepping `interpolate` value puts the riser, in
 * {@link StepDirection} terms. Vega-Lite hands these to the matching d3
 * curve, so `step-after` rises after the horizontal run at the next x
 * (`hv`), `step-before` rises first at the current x (`vh`), and plain
 * `step` rises at the midpoint (`mid`). Every other value — `linear`,
 * `monotone`, `basis`, absent — interpolates and is not a step.
 */
const STEP_DIRECTION_BY_INTERPOLATE: Partial<Record<string, StepDirection>> = {
  'step': 'mid',
  'step-before': 'vh',
  'step-after': 'hv',
};

/**
 * The `extent` a composite mark declares — how far its interval reaches.
 *
 * Read for one purpose: {@link extractErrorBarData}'s fallback reproduces
 * Vega-Lite's default spread and refuses to guess any other.
 *
 * @param spec - The layer's spec fragment
 * @returns The declared extent, or `undefined` when the spec leaves it
 * to Vega-Lite
 */
function getMarkExtent(spec: VegaLiteSpec): string | undefined {
  if (!spec.mark || typeof spec.mark === 'string')
    return undefined;
  return spec.mark.extent;
}

/** A compiled scale as far as the adapter reads one. */
type CompiledScale = NonNullable<ReturnType<VegaView['scale']>>;

/**
 * Read a scale off the compiled view.
 *
 * Two things make this less direct than it looks. Vega **throws** for a
 * scale name it does not recognise rather than returning nothing, and a
 * scale is named after the view that owns it (`names.ts`): the outermost
 * view sharing it, which may be the layer itself, where its layered spec
 * resolves the scale `independent` (`layer_<i>_y`), a concat child
 * (`concat_0_y`), or the top level (`y`). So the view's own name is tried
 * first, then each view around it, out to the top level.
 *
 * The scale returned is also a function, as every Vega scale is, from a value
 * of its domain to the position that value is drawn at, which
 * {@link drawnFirstPlace} calls.
 *
 * @param view - The compiled view, when one was supplied
 * @param channel - The scale's channel — a positional axis, or `color`
 * @param scopes - The compiled names of the views whose scales the layer can
 * read, its own first
 * @returns The scale, or `undefined` when no such scale with a domain is in
 * scope
 */
function readScale(
  view: VegaView | undefined,
  channel: string,
  scopes: readonly string[],
): CompiledScale | undefined {
  if (!view || typeof view.scale !== 'function')
    return undefined;
  const candidates = new Set(scopes.map(scope => compiledName(scope, channel)));
  for (const candidate of candidates) {
    try {
      const scale = view.scale(candidate);
      const domain = scale?.domain();
      if (scale && Array.isArray(domain) && domain.length > 0)
        return scale;
    } catch {
      // Not in scope from here — try the next candidate name.
    }
  }
  return undefined;
}

/**
 * Read a scale's domain off the compiled view. See {@link readScale}.
 *
 * @param view - The compiled view, when one was supplied
 * @param channel - The scale's channel — a positional axis, or `color`
 * @param scopes - The compiled names of the views whose scales the layer can
 * read, its own first
 * @returns The domain, or `undefined` when no such scale is in scope
 */
function readScaleDomain(
  view: VegaView | undefined,
  channel: string,
  scopes: readonly string[],
): unknown[] | undefined {
  return readScale(view, channel, scopes)?.domain();
}

/**
 * Where a bump chart draws first place, for {@link MaidrLayer.firstPlace},
 * where that is certain, and `undefined` where it is not.
 *
 * Said only where certain, because a layer that says it is not measured.
 * Unsaid, `BumpTrace` reads it off the markers the highlight draws on the
 * points, which it gets right wherever they are laid out; said wrong, Up and
 * Down would move against the drawing. Certain in three cases:
 *
 * - The y channel has no scale (`scale: null`), so each rank is drawn its own
 *   number of pixels down the page, and first place is at the top.
 * - A compiled scale of this layer's holds its ranks: its own, where its
 *   layered spec resolves y `independent`, or the one it shares. See
 *   {@link drawnFirstPlace}.
 * - There is no such scale, the layer is not one of a layered spec, whose
 *   shared scale also takes in its siblings' settings, and its y channel uses
 *   only settings measured to draw first place where they say. See
 *   {@link declaredFirstPlace}.
 *
 * @param view - The compiled view, when one was supplied
 * @param y - The layer's y channel, merged with any parent's
 * @param scopes - The compiled names of the views whose scales the layer can
 * read, its own first
 * @param layered - Whether the layer is one of a layered spec
 * @returns Where first place is drawn, or `undefined` where that is not certain
 */
function firstPlaceOf(
  view: VegaView | undefined,
  y: VegaLiteChannelDef | undefined,
  scopes: readonly string[],
  layered: boolean,
): 'top' | 'bottom' | undefined {
  if (y?.scale === null)
    return 'top';
  const scale = readScale(view, 'y', scopes);
  if (scale)
    return drawnFirstPlace(scale);
  return layered ? undefined : declaredFirstPlace(y);
}

/**
 * A value of a rank axis's domain as the rank it is: a number, or a string
 * of one, which the line's points are read as too.
 *
 * @param value - A value of the domain
 * @returns The rank, or `NaN` when the value is not one
 */
function rankOf(value: unknown): number {
  if (typeof value === 'number')
    return value;
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
}

/**
 * Where a compiled y scale draws first place: the best rank of its domain
 * above the worst, or below. The scale has already taken in everything that
 * turns an axis round, `reverse`, a domain written out, a `sort` and the
 * scale's type. A domain holding fewer than two ranks, or a scale drawing both
 * at one height, says nothing.
 *
 * @param scale - The layer's compiled y scale
 * @returns Where first place is drawn, or `undefined` where the scale cannot
 * say
 */
function drawnFirstPlace(scale: CompiledScale): 'top' | 'bottom' | undefined {
  // A compiled Vega scale is also a function, from a value of its domain to
  // the position that value is drawn at.
  const position: unknown = scale;
  if (typeof position !== 'function')
    return undefined;
  const drawnAt = position as (value: unknown) => unknown;
  let best: { value: unknown; rank: number } | undefined;
  let worst: { value: unknown; rank: number } | undefined;
  for (const value of scale.domain()) {
    const rank = rankOf(value);
    if (!Number.isFinite(rank))
      continue;
    if (!best || rank < best.rank)
      best = { value, rank };
    if (!worst || rank > worst.rank)
      worst = { value, rank };
  }
  if (!best || !worst || best.rank === worst.rank)
    return undefined;
  const bestAt = Number(drawnAt(best.value));
  const worstAt = Number(drawnAt(worst.value));
  if (!Number.isFinite(bestAt) || !Number.isFinite(worstAt) || bestAt === worstAt)
    return undefined;
  return bestAt < worstAt ? 'top' : 'bottom';
}

/** The y scale settings {@link declaredFirstPlace} reads, or has measured to turn nothing round. */
const SPEC_SCALE_SETTINGS: ReadonlySet<string> = new Set(['reverse', 'domain', 'zero', 'nice', 'padding']);

/**
 * Where a y channel draws first place, read from the spec alone, and only
 * from settings measured to draw it where they say (vega-lite 5.23).
 *
 * A continuous scale draws small values at the bottom, so on `rank:Q` first
 * place is at the top only when reversed, as on a Chart.js or Highcharts axis.
 * A discrete one lays its first value out at the top, so on `rank:O`, the
 * axis the Vega-Lite and Altair galleries draw a bump chart on, first place is
 * at the top unreversed. Measured on vega 5.33, rank 1 of 3 on a 200-pixel
 * axis: at 133 on `rank:Q`, 67 reversed; at 33 on `rank:O`, 167 reversed.
 *
 * Each of `reverse`, a numeric `domain` written largest first and
 * `sort: 'descending'` turns that round. A continuous scale reads a
 * descending sort as `reverse` where `reverse` is not written; a discrete one
 * ignores its sort where its domain is written out. `zero`, `nice` and
 * `padding` turn nothing round. Anything else is not certain and says
 * nothing: another type or none, another scale setting or `sort`, a `reverse`
 * given as an expression, a domain not written as numbers.
 *
 * @param y - The layer's y channel, merged with any parent's
 * @returns Where first place is drawn, or `undefined` where that is not certain
 */
function declaredFirstPlace(y: VegaLiteChannelDef | undefined): 'top' | 'bottom' | undefined {
  const discrete = y?.type === 'ordinal' || y?.type === 'nominal';
  if (!discrete && y?.type !== 'quantitative')
    return undefined;
  const scale = y?.scale ?? {};
  if (Object.keys(scale).some(setting => !SPEC_SCALE_SETTINGS.has(setting)))
    return undefined;
  const { reverse, domain } = scale;
  if (reverse !== undefined && typeof reverse !== 'boolean')
    return undefined;
  const sort = y?.sort;
  if (sort !== undefined && sort !== 'ascending' && sort !== 'descending')
    return undefined;
  let largestFirst = false;
  if (domain !== undefined) {
    // A discrete domain lists its values in the order they are laid out; a
    // continuous one is its two ends.
    if (!Array.isArray(domain) || domain.length < 2 || (!discrete && domain.length !== 2)
      || !domain.every((value): value is number => typeof value === 'number')) {
      return undefined;
    }
    largestFirst = domain.indexOf(Math.max(...domain)) < domain.indexOf(Math.min(...domain));
  }
  const descending = sort === 'descending' && !(discrete && domain !== undefined);
  const reversed = reverse ?? (descending && !discrete);
  // Where the scale's type draws the smallest rank, first place, when nothing
  // turns the axis round: a discrete scale lays its values out from the top,
  // smallest first, and a continuous one draws small values at the bottom.
  const smallestOnTop = discrete;
  // Each of these turns the axis round once, so two turn it back.
  const turnings = Number(reversed) + Number(largestFirst) + Number(descending && discrete);
  const turnedRound = turnings % 2 === 1;
  return smallestOnTop !== turnedRound ? 'top' : 'bottom';
}

/**
 * The step convention a spec's mark draws, or `undefined` when it draws an
 * ordinary interpolated line.
 */
function getStepDirection(spec: VegaLiteSpec): StepDirection | undefined {
  if (!spec.mark || typeof spec.mark === 'string')
    return undefined;
  const { interpolate } = spec.mark;
  return interpolate === undefined ? undefined : STEP_DIRECTION_BY_INTERPOLATE[interpolate];
}

/**
 * Map a Vega-Lite mark type + encoding to a MAIDR trace type.
 *
 * Some marks produce different MAIDR types depending on encoding:
 *   - `bar` with `bin` on x/y          → HISTOGRAM
 *   - `bar` with color/fill + stack    → STACKED / NORMALIZED / DODGED
 *   - `bar` or `rule` spanning x–x2 / y–y2 → GANTT, or WATERFALL when the
 *     bounds are consecutive running totals
 *   - `rule` with one positional field → nothing: a reference line or a
 *     lollipop's stem states no interval of its own
 *   - `text` on two continuous axes    → SCATTER whose points carry `label`
 *   - `text` on a categorical axis, or with no `text` channel → nothing:
 *     a value written over a bar, which the bar already announces
 *   - `rect`                           → HEATMAP
 *   - `point` / `circle` / `square` / `tick` → SCATTER, or DOT when one
 *     positional channel is a category
 *   - `tick` with one positional channel → RUG: the marks stand on one axis
 *     and carry a position and nothing else
 *   - `line` with a stepping `interpolate` → STEP
 *   - `area`                           → AREA / STACKED_AREA / NORMALIZED_AREA
 *   - `arc` with a `theta` encoding    → PIE (a doughnut is the same mark
 *     with an `innerRadius`, and reads identically)
 *   - `arc` with a `radius` field      → POLAR_AREA
 *   - `errorbar` / `errorband`         → ERROR_BAR
 */
/**
 * Reads the `stack` setting a spec declares, from whichever axis carries it.
 *
 * `??` cannot do this job, and the difference is not cosmetic: Vega-Lite
 * spells "do not stack" as either `false` or `null`, and a nullish coalesce
 * discards the `null` before any check can see it, falls through to the other
 * axis, and reports `undefined` — which every caller reads as "stack by
 * default", the exact opposite of what the spec asked for.
 *
 * `undefined` here therefore means "no axis declared one", and only that.
 *
 * @param encoding - The layer's encoding, when it has one
 * @returns The declared stack setting, or undefined when none is declared
 */
function declaredStack(
  encoding?: VegaLiteEncoding,
): VegaLiteChannelDef['stack'] {
  return encoding?.y?.stack !== undefined
    ? encoding.y.stack
    : encoding?.x?.stack;
}

/**
 * Whether a declared stack setting turns stacking off.
 *
 * @param stack - The value {@link declaredStack} returned
 * @returns True when the spec asked for unstacked marks
 */
function isUnstacked(stack: VegaLiteChannelDef['stack']): boolean {
  return stack === false || stack === null;
}

/**
 * Whether a channel names a category rather than measuring a magnitude.
 *
 * Declared types only: a channel Vega-Lite infers as quantitative carries no
 * `type` in the spec the adapter reads, and reading that silence as
 * "categorical" would turn ordinary scatters into dot plots. `temporal` is
 * a magnitude here — a time axis is continuous, and a scatter over dates is
 * a scatter.
 *
 * @param channel - The channel to classify, when the spec declares one
 * @returns True when the channel is nominal or ordinal
 */
function isCategorical(channel?: VegaLiteChannelDef): boolean {
  return channel?.type === 'nominal' || channel?.type === 'ordinal';
}

/**
 * Whether a channel is bound to a data field.
 *
 * `x2` / `y2` accept a `datum` constant as readily as a field, and the two
 * mean different charts: a second bound taken from the data draws an
 * interval, while a constant one is the baseline an ordinary bar already
 * stands on.
 *
 * @param channel - The channel to test, when the spec declares one
 * @returns True when the channel reads a field
 */
function hasField(channel?: VegaLiteChannelDef): boolean {
  return typeof channel?.field === 'string' && channel.field.length > 0;
}

/**
 * Whether a fitted curve is what the mark is drawing.
 *
 * `regression` and `loess` are the two Vega-Lite transforms that replace the
 * rows with a fit: measured on twenty-four alternating points, `loess` hands
 * back the smoothed curve and `regression` the fitted line's two endpoints,
 * neither of which is an observation. So the mark is drawing a model, and
 * `TraceType.SMOOTH` is the type for that.
 *
 * Read as `line`, such a layer announces itself as a series the chart does
 * not draw -- the same defect `bellcurve` had on the Highcharts side (#1138)
 * and `linearRegressionY` never had on the Observable one, which has always
 * read it as a smooth. Four producers call a fitted curve a smooth; this
 * makes Vega-Lite the fifth (#1162).
 *
 * `density` is deliberately absent. It also replaces the rows, but the
 * author chooses `line` or `area` for it deliberately and both are ordinary
 * readings of a curve, so overriding them would discard a statement the spec
 * makes. That half is left open on #1162 rather than ridden in on this one.
 *
 * @param transform - The transforms in scope for the layer, parent first
 * @returns Whether a regression or loess fit feeds the mark
 */
function hasFittedCurveTransform(transform?: VegaLiteTransform[]): boolean {
  if (!Array.isArray(transform))
    return false;
  return transform.some(entry =>
    entry?.regression !== undefined || entry?.loess !== undefined,
  );
}

/**
 * Whether a spec accumulates a running total.
 *
 * The one thing that separates a waterfall from any other bar spanning
 * `y`–`y2`: a waterfall's bounds are consecutive running totals, and
 * Vega-Lite has exactly one way to compute those — a `window` transform
 * summing the contributions. Without it the two bounds are two measured
 * values, and calling their difference a contribution to a total would
 * invent an accumulation the chart never drew.
 *
 * @param transform - The transforms in scope for the layer, parent first
 * @returns True when one of them sums over a window
 */
function hasRunningSumTransform(transform?: VegaLiteTransform[]): boolean {
  if (!Array.isArray(transform))
    return false;
  return transform.some(entry =>
    Array.isArray(entry?.window) && entry.window.some(op => op?.op === 'sum'),
  );
}

/**
 * Window operations that compute a place in a table rather than a number
 * measured off the data. `row_number` is deliberately absent: it counts
 * rows in whatever order they arrive and means nothing about the values,
 * so a line drawn against it is not a bump chart.
 */
const RANK_WINDOW_OPS: ReadonlySet<string> = new Set(['rank', 'dense_rank']);

/**
 * The column a `window` transform ranks into, when one does.
 *
 * A bump chart is a line chart whose y axis is a *rank*, and Vega-Lite has
 * one way to compute one. The mark says nothing — a bump chart and a line
 * chart are the same `line` — so the transform is the only signal, and the
 * ranked column has to be named for the encoding to be checked against it.
 * The Vega-Lite schema makes `as` required on every window operation, so
 * it always is.
 *
 * @param transform - The transforms in scope for the layer, parent first
 * @returns The ranked column's name, or `undefined` when none is ranked
 */
function rankedColumn(transform?: VegaLiteTransform[]): string | undefined {
  if (!Array.isArray(transform))
    return undefined;
  for (const entry of transform) {
    if (!Array.isArray(entry?.window))
      continue;
    for (const operation of entry.window) {
      if (operation?.op != null && RANK_WINDOW_OPS.has(operation.op) && operation.as)
        return operation.as;
    }
  }
  return undefined;
}

/**
 * The key / value columns a `fold` transform produces, when one is present.
 *
 * Vega-Lite documents the default pair as `["key", "value"]`, which the
 * canonical parallel coordinates spec relies on.
 *
 * @param transform - The transforms in scope for the layer, parent first
 * @returns The two output column names, or `undefined` when nothing folds
 */
function foldedColumns(
  transform?: VegaLiteTransform[],
): { keyColumn: string; valueColumn: string } | undefined {
  if (!Array.isArray(transform))
    return undefined;
  for (const entry of transform) {
    if (!Array.isArray(entry?.fold))
      continue;
    const as = Array.isArray(entry.as) ? entry.as : undefined;
    return {
      keyColumn: as?.[0] ?? 'key',
      valueColumn: as?.[1] ?? 'value',
    };
  }
  return undefined;
}

/**
 * The `density` transform in a set of transforms, when there is one.
 *
 * Vega-Lite documents the default output pair as `["value", "density"]` —
 * the sample position first, the estimate second.
 *
 * @param transform - The transforms in scope for the layer, parent first
 * @returns The estimated field, its grouping keys and its output columns,
 * or `undefined` when nothing estimates a density
 */
function findDensityTransform(transform?: VegaLiteTransform[]): {
  groupby: string[];
  valueColumn: string;
  densityColumn: string;
} | undefined {
  if (!Array.isArray(transform))
    return undefined;
  for (const entry of transform) {
    if (typeof entry?.density !== 'string')
      continue;
    const as = Array.isArray(entry.as) ? entry.as : undefined;
    return {
      groupby: Array.isArray(entry.groupby) ? entry.groupby : [],
      valueColumn: as?.[0] ?? 'value',
      densityColumn: as?.[1] ?? 'density',
    };
  }
  return undefined;
}

/**
 * Whether a `line` layer draws one polyline per observation across several
 * variables — a parallel coordinates plot.
 *
 * Vega-Lite has no such mark, and the gallery's own recipe is what the
 * shape is: fold the variables into one `key` / `value` pair, put the key
 * on x so each variable gets its own tick, and split the mark with a
 * `detail` channel so one polyline is drawn per observation rather than
 * one zig-zag through all of them. All three are needed — a fold whose key
 * is *not* on x is a long-format multi-series line chart, and a fold
 * without a `detail` is a single path joining every row.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @param transform - The transforms in scope for the layer
 * @returns The fold's output columns, or `null` when this is not one
 */
function resolveFoldedAxes(
  encoding?: VegaLiteEncoding,
  transform?: VegaLiteTransform[],
): { keyColumn: string; valueColumn: string } | null {
  const folded = foldedColumns(transform);
  if (!folded || !hasField(encoding?.detail))
    return null;
  return encoding?.x?.field === folded.keyColumn ? folded : null;
}

/**
 * What a point-shaped mark reads as.
 *
 * A point mark against a category is a Cleveland dot plot, not a scatter:
 * one of its two coordinates is a name. `extractScatterData` coerces both
 * channels with `Number()`, so reading one as a scatter put `x: NaN` on
 * every point -- audible as silence at every sample. Exactly one categorical
 * positional channel, because a point with two (a dot matrix) has no
 * magnitude to sonify at all, and a point with none is a scatter.
 *
 * @param encoding - The layer's encoding, when it has one
 * @returns DOT against a category, SCATTER otherwise
 */
function resolvePointMarkType(encoding?: VegaLiteEncoding): TraceType {
  const categoricalX = isCategorical(encoding?.x);
  const categoricalY = isCategorical(encoding?.y);
  if (hasField(encoding?.x) && hasField(encoding?.y) && categoricalX !== categoricalY) {
    return TraceType.DOT;
  }
  return TraceType.SCATTER;
}

/**
 * Classify a mark that spans a range on one axis instead of standing on a
 * baseline.
 *
 * Both shapes draw a floating span from a positional channel to its `2`
 * counterpart, with the remaining axis naming the row: a gantt lane, a
 * waterfall step. They are told apart by {@link hasRunningSumTransform}.
 *
 * `bar` and `rule` both reach this. Which of the two an author writes is a
 * choice about how thick the span is drawn, not about what it means — the
 * same two bounds on the same two channels — and reading only one of them
 * left an ordinary range chart unread for the sake of its mark's name
 * (#1122).
 *
 * @param mark - The mark being classified, named only for the warning
 * @param encoding - The layer's encoding, merged with any parent's
 * @param transform - The transforms in scope for the layer
 * @returns The trace type, or `null` when the mark spans no range
 */
function resolveRangedBarType(
  mark: string,
  encoding?: VegaLiteEncoding,
  transform?: VegaLiteTransform[],
): TraceType | null {
  // A ranged bar needs a category axis to lay its rows out along; without
  // one there is nothing to name the lane or the step, and the mark is
  // some other chart the adapter has no reading for.
  if (hasField(encoding?.y) && hasField(encoding?.y2) && isCategorical(encoding?.x)) {
    return hasRunningSumTransform(transform) ? TraceType.WATERFALL : TraceType.GANTT;
  }
  if (hasField(encoding?.x) && hasField(encoding?.x2) && isCategorical(encoding?.y)) {
    return hasRunningSumTransform(transform) ? TraceType.WATERFALL : TraceType.GANTT;
  }
  // Both bounds are there but the axis opposite them left its type to
  // Vega-Lite's inference, which the spec alone cannot recover — see
  // `isCategorical`. Say which one line of the spec would fix it, and say
  // what the mark falls back to, which is not the same for the two: a `bar`
  // reads as an ordinary one whose magnitude is the lower bound by itself —
  // a silent misread — while a `rule` has no other reading and is left out
  // of the figure altogether.
  if ((hasField(encoding?.y) && hasField(encoding?.y2))
    || (hasField(encoding?.x) && hasField(encoding?.x2))) {
    const fallback = mark === 'bar'
      ? 'reading it as an ordinary bar.'
      : `leaving the ${mark} unread.`;
    console.warn(
      `[maidr/vegalite] A ${mark} spanning two positional bounds needs an explicit `
      + '"nominal" or "ordinal" type on the axis opposite them to read as a gantt '
      + `or a waterfall; ${fallback}`,
    );
  }
  return null;
}

function resolveTraceType(
  mark: string,
  encoding?: VegaLiteEncoding,
  stepDirection?: StepDirection,
  transform?: VegaLiteTransform[],
): TraceType | null {
  switch (mark) {
    case 'bar': {
      // Before the binning and stacking tests: a bar drawn between two
      // positions on one axis carries no magnitude for either of them to
      // read.
      const ranged = resolveRangedBarType(mark, encoding, transform);
      if (ranged) {
        return ranged;
      }
      if (encoding?.x?.bin || encoding?.y?.bin) {
        return TraceType.HISTOGRAM;
      }
      if (encoding?.color?.field || encoding?.fill?.field) {
        const stack = declaredStack(encoding);
        // `xOffset` (or `yOffset`) with a field is the modern Vega-Lite way
        // to dodge bars side-by-side. Treat its presence as a DODGED hint
        // even when `stack` is not explicitly disabled.
        const hasOffsetField
          = !!encoding?.xOffset?.field || !!encoding?.yOffset?.field;
        if (hasOffsetField || isUnstacked(stack)) {
          return TraceType.DODGED;
        }
        if (stack === 'normalize') {
          return TraceType.NORMALIZED;
        }
        return TraceType.STACKED;
      }
      return TraceType.BAR;
    }
    // Three charts share the `line` mark and are told apart by what fed
    // it, since the mark itself says only "join these points up".
    //
    // A `trail` joins them: Vega-Lite's own description is a line whose width
    // can vary, and both compile to one `<path>` per series over the same
    // channels, so every reading below applies to it unchanged. The width is
    // the one thing lost -- `LinePoint` carries a coordinate pair and no
    // thickness -- which is a second encoding of something a reader reaches by
    // navigating, and better lost than the whole chart, which is what the
    // default branch used to cost it (#1063).
    case 'line':
    case 'trail': {
      if (stepDirection) {
        return TraceType.STEP;
      }
      // A folded key on x with a `detail` split is the gallery's parallel
      // coordinates recipe — every column is a different quantity, which
      // is the whole chart and what the pitch has to carry.
      if (resolveFoldedAxes(encoding, transform)) {
        return TraceType.PARALLEL;
      }
      // A y axis reading a ranked column is a bump chart. The rank has to
      // be the thing plotted, not merely computed: the same window
      // transform is also how a spec sorts or filters to a top-n, and
      // those draw the underlying magnitude, which is an ordinary line.
      const rank = rankedColumn(transform);
      if (rank !== undefined && encoding?.y?.field === rank) {
        return TraceType.BUMP;
      }
      // After the three above, which are all about *what was plotted*; this
      // one is about the rows having been replaced by a fit.
      if (hasFittedCurveTransform(transform)) {
        return TraceType.SMOOTH;
      }
      return TraceType.LINE;
    }
    // An area used to fall through to `line`, which read a stacked chart's
    // band height as if it were the only magnitude drawn. Vega-Lite stacks an
    // area by default as soon as a series channel is present — `stack` has to
    // be turned *off* to get overlapping bands — so the default branch here
    // is the stacked one, the opposite of `bar` above.
    case 'area': {
      const stack = declaredStack(encoding);
      if (stack === 'normalize') {
        return TraceType.NORMALIZED_AREA;
      }
      const hasSeries = !!encoding?.color?.field || !!encoding?.fill?.field;
      if (hasSeries && !isUnstacked(stack)) {
        return TraceType.STACKED_AREA;
      }
      // Unstacked, so the bands are independent and each reads as its own
      // series. A stepped one keeps its staircase reading: with nothing
      // accumulating, STEP loses nothing that AREA would preserve.
      return stepDirection ? TraceType.STEP : TraceType.AREA;
    }
    case 'point':
    case 'circle':
    case 'square':
      return resolvePointMarkType(encoding);
    // A tick bound to one quantitative channel is a rug: every mark stands
    // on that axis at its observation's value and the other axis carries
    // nothing. Read as a scatter it was a point trace whose other
    // coordinate was a constant, so every tick sounded the same note and
    // the clustering the chart is drawn to show was inaudible (#1132). A
    // tick with both channels is a strip plot against a category, or a
    // scatter drawn with ticks, and reads as the point marks above do; a
    // tick on one *categorical* axis has no position to read and keeps
    // the reading it always had rather than becoming a rug of nothing.
    case 'tick': {
      const bound = hasField(encoding?.x) ? encoding?.x : hasField(encoding?.y) ? encoding?.y : undefined;
      const onOneAxis = hasField(encoding?.x) !== hasField(encoding?.y);
      return onOneAxis && !isCategorical(bound)
        ? TraceType.RUG
        : resolvePointMarkType(encoding);
    }
    // A `rule` draws a segment, and `x`–`x2` (or `y`–`y2`) makes that segment
    // an interval per row — the same chart `bar` draws with the same two
    // channels, differing only in how thick it is painted. Vega-Lite's own
    // gallery reaches for `rule` to draw one, and the mark resolved to
    // nothing, so the chart went unread for the sake of its mark's name
    // (#1122).
    //
    // Only when both bounds are there. A `rule` with one positional field is
    // a reference line drawn across the frame, and one with `x` and `y` is a
    // lollipop's stem running up from the baseline — neither carries an
    // interval any row of the data states, and both keep resolving to `null`
    // here. A stem under a dot layer is collapsed into the lollipop or
    // dumbbell it draws before this runs, by `convertPairedLayers`.
    case 'rule':
      return resolveRangedBarType(mark, encoding, transform);
    // A `text` mark writes a name at a position, and on two continuous axes
    // that is a labelled scatter -- the country-names-against-GDP chart
    // `ScatterPoint.label` exists for. It resolved to nothing, so such a
    // figure came back with no layers at all (#1124).
    //
    // Only on two continuous scales, which is the rule #1106 settled for the
    // Observable side and settles here for the same reason: a `text` on a
    // categorical axis is a value written over a bar or into a heatmap cell,
    // and the mark beside it already announces that number. Reading it here
    // would announce every count twice, once as a bar and once as a point
    // standing at the same place.
    //
    // A `text` with no `text` channel draws nothing to read, and a `text`
    // layer that labels another layer is claimed before this runs, its names
    // handed to the layer it labels -- see `labelOverlays`.
    case 'text':
      if (!hasField(encoding?.text))
        return null;
      return hasField(encoding?.x) && hasField(encoding?.y)
        && !isCategorical(encoding?.x) && !isCategorical(encoding?.y)
        ? TraceType.SCATTER
        : null;
    case 'rect':
      return TraceType.HEATMAP;
    case 'boxplot':
      return TraceType.BOX;
    // Two channels an arc can carry its magnitude on, and they are
    // different charts. `radius` bound to a field makes the wedge's length
    // the value — a polar area, coxcomb or rose — which is read as a radar
    // is. `theta` alone makes it a pie. An arc with neither has no
    // magnitude to navigate, so it stays unsupported rather than being
    // announced as a pie whose values MAIDR would have to invent.
    case 'arc':
      if (hasField(encoding?.radius)) {
        return TraceType.POLAR_AREA;
      }
      return encoding?.theta ? TraceType.PIE : null;
    // Composite marks, handled by name the way `boxplot` above is.
    // Vega-Lite computes the bounds itself and compiles them into
    // `lower_<field>` / `upper_<field>` columns; both marks draw the same
    // three magnitudes and differ only in whether the samples are joined
    // into a band.
    case 'errorbar':
    case 'errorband':
      return TraceType.ERROR_BAR;
    // The one mark that names itself. `geoshape` draws geography and
    // nothing else compiles to it, so no author sentence is needed to
    // recognise a map — but a map is only a *choropleth* once a value
    // shades it. A `geoshape` with no colour or fill field is the outline
    // layer such a spec is usually built on top of: it carries no data, and
    // it is left unread rather than announced as a chart with no values.
    case 'geoshape':
      return hasField(encoding?.color) || hasField(encoding?.fill)
        ? TraceType.CHOROPLETH
        : null;
    default:
      return null;
  }
}

/** Extract axis label from an encoding channel. */
function getAxisLabel(channel?: VegaLiteChannelDef): string {
  if (!channel)
    return '';
  if (channel.axis && channel.axis.title != null)
    return channel.axis.title;
  if (channel.title)
    return channel.title;
  return channel.field ?? '';
}

/**
 * Build an AxisConfig from an encoding channel: its label, and a date format
 * when the channel is a temporal one (see {@link temporalFormat}).
 */
function getAxisConfig(channel?: VegaLiteChannelDef): { label: string; format?: AxisFormat } {
  const format = temporalFormat(channel);
  return { label: getAxisLabel(channel), ...(format ? { format } : {}) };
}

/** The parts a Vega-Lite time unit is spelled from, longest first. */
const TIME_UNIT_PARTS = [
  'milliseconds',
  'dayofyear',
  'quarter',
  'minutes',
  'seconds',
  'month',
  'hours',
  'year',
  'week',
  'date',
  'day',
] as const;

/** The `Intl` field each part of a time unit is written with. */
const TIME_UNIT_FIELDS: Partial<Record<typeof TIME_UNIT_PARTS[number], Intl.DateTimeFormatOptions>> = {
  year: { year: 'numeric' },
  month: { month: 'short' },
  date: { day: 'numeric' },
  day: { weekday: 'long' },
  hours: { hour: 'numeric' },
  minutes: { minute: '2-digit' },
  seconds: { second: '2-digit' },
  milliseconds: { fractionalSecondDigits: 3 },
};

/**
 * The date fields a time unit keeps, or `undefined` for a unit with a part
 * `Intl` has no field for (a quarter, a week, a day of the year) or none.
 *
 * `yearmonth` keeps the year and the month, `hoursminutes` the hour and the
 * minute. A month on its own is written in full ("January"), as a weekday is.
 *
 * @param unit - The unit, without its `utc` prefix
 * @returns The fields to write a value of it with
 */
function timeUnitFields(unit: string): Intl.DateTimeFormatOptions | undefined {
  const fields: Intl.DateTimeFormatOptions = {};
  let rest = unit;
  while (rest.length > 0) {
    const part = TIME_UNIT_PARTS.find(candidate => rest.startsWith(candidate));
    const field = part === undefined ? undefined : TIME_UNIT_FIELDS[part];
    if (part === undefined || field === undefined)
      return undefined;
    Object.assign(fields, field);
    rest = rest.slice(part.length);
  }
  if (unit === 'month')
    fields.month = 'long';
  return Object.keys(fields).length > 0 ? fields : undefined;
}

/**
 * The format a temporal channel's values are announced in.
 *
 * Vega-Lite carries a temporal field as epoch milliseconds, and the adapter
 * handed them over as they are: every point of a time series was announced
 * as a number ("When is 1,705,276,800,000"). A date format writes the
 * instant in the zone the axis is drawn in: the reader's own, or UTC on a
 * `utc` scale or under a `utc…` time unit.
 *
 * A time unit names the fields it keeps -- `yearmonth` reads "Jan 2024",
 * `month` "January", `hours` "9 AM" -- and written from the instant itself
 * they are the ones the truncated value has. Without one the format is a
 * bare date, and the time of day is added when two instants are less than a
 * day apart.
 *
 * @param channel - The channel
 * @returns The format, or `undefined` for a channel that is not temporal
 */
function temporalFormat(channel?: VegaLiteChannelDef): AxisFormat | undefined {
  if (channel === undefined || (channel.type !== 'temporal' && channel.timeUnit == null))
    return undefined;
  const declared = channel.timeUnit;
  const named = typeof declared === 'string'
    ? declared
    : typeof declared?.unit === 'string' ? declared.unit : undefined;
  const unit = named?.replace(/^utc/, '').replace(/^binned/, '');
  const utc = channel.scale?.type === 'utc'
    || named?.startsWith('utc') === true
    || (typeof declared === 'object' && declared !== null && declared.utc === true);
  const fields = unit === undefined ? undefined : timeUnitFields(unit);
  const dateOptions: Intl.DateTimeFormatOptions = { ...fields, ...(utc ? { timeZone: 'UTC' } : {}) };
  return Object.keys(dateOptions).length > 0 ? { type: 'date', dateOptions } : { type: 'date' };
}

/**
 * The column Vega-Lite writes a channel's time unit to: `yearmonth_date` for
 * `timeUnit: 'yearmonth'` on the field `date`, with the unit's `utc` prefix
 * and, for a unit given as an object, its `maxbins` and `step`.
 *
 * @param channel - The channel
 * @returns The column, or `undefined` for a channel with no time unit or field
 */
function timeUnitColumn(channel?: VegaLiteChannelDef): string | undefined {
  const declared = channel?.timeUnit;
  const field = channel?.field;
  if (declared == null || typeof field !== 'string')
    return undefined;
  if (typeof declared === 'string')
    return `${declared}_${field}`;
  if (typeof declared.unit !== 'string')
    return undefined;
  const unit = declared.utc === true && !declared.unit.startsWith('utc') ? `utc${declared.unit}` : declared.unit;
  const maxbins = typeof declared.maxbins === 'number' ? `_maxbins_${declared.maxbins}` : '';
  const step = typeof declared.step === 'number' ? `_step_${declared.step}` : '';
  return `${unit}${maxbins}${step}_${field}`;
}

/** The channels that place a mark, whose time unit is read as an instant. */
const POSITION_CHANNELS: ReadonlySet<string> = new Set(['x', 'y']);

/** The channels that name a mark's group, whose time unit is read as a name. */
const GROUP_CHANNELS: readonly (keyof VegaLiteEncoding)[] = ['color', 'fill', 'stroke', 'detail', 'xOffset', 'yOffset'];

/**
 * A layer's rows and encoding, with each channel that has a time unit
 * reading the unit's own column.
 *
 * Vega-Lite writes a time unit's value to a column of its own
 * (`month_date`) and draws the mark there. The readers look a channel up by
 * its field, which is the date as it was given, or nothing at all on an
 * aggregate, whose rows keep only the unit's column. So a monthly mean was
 * announced with no position, a box plot by month had a box for every date,
 * and two channels on one field (`x: month(date)`, `color: year(date)`)
 * were read as one.
 *
 * A channel that places the mark carries the unit's value as its instant,
 * which the axis's date format writes. A channel that groups marks has no
 * axis to write it, so its value is carried as the name the format gives it
 * ("2012"), under a column of its own: the unit's column may be a position
 * as well.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding
 * @returns The rows and the encoding to read them with
 */
function withTimeUnitColumns(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): { rows: Record<string, unknown>[]; encoding: VegaLiteEncoding } {
  const instants = new Set<string>();
  const names = new Map<string, { column: string; written: Intl.DateTimeFormat }>();
  const read: Record<string, VegaLiteChannelDef> = {};
  for (const key of [...POSITION_CHANNELS, ...GROUP_CHANNELS] as (keyof VegaLiteEncoding)[]) {
    const channel = encoding[key] as VegaLiteChannelDef | undefined;
    const column = timeUnitColumn(channel);
    if (channel === undefined || column === undefined || !rows.some(row => row[column] != null))
      continue;
    // The label a channel falls back to is its field, which is now a column.
    const title = channel.title ?? channel.field;
    if (POSITION_CHANNELS.has(key)) {
      instants.add(column);
      read[key] = { ...channel, field: column, title };
      continue;
    }
    const named = `${column} (${key})`;
    names.set(named, { column, written: new Intl.DateTimeFormat('en-US', temporalFormat(channel)?.dateOptions) });
    read[key] = { ...channel, field: named, title };
  }
  if (Object.keys(read).length === 0)
    return { rows, encoding };
  return {
    encoding: { ...encoding, ...read },
    rows: rows.map((row) => {
      const next = { ...row };
      // The unit's value is a `Date` in an aggregated row; the readers take
      // a position as a number or as text.
      for (const column of instants)
        next[column] = parsedInstant(row[column]) ?? row[column];
      for (const [named, { column, written }] of names) {
        const instant = parsedInstant(row[column]);
        next[named] = instant === null ? row[column] : written.format(instant);
      }
      return next;
    }),
  };
}

/**
 * A date or a date and time written in ISO 8601: `2024-01`, `2024-01-15`,
 * `2024-01-15T09:00`, with seconds, a fraction and a zone or `Z` if given.
 * A year on its own is left out: see {@link holdsWrittenTimes}.
 */
const ISO_DATE = /^[+-]?\d{4,6}-\d{2}(?:-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?)?$/;

/**
 * A layer's rows with the ISO dates of each temporal field as the instants
 * Vega parses them to.
 *
 * Vega-Lite has Vega parse a temporal field with `Date.parse` unless the
 * data's `format.parse` says otherwise, and a compiled view hands the field
 * over as epoch milliseconds. A spec converted on its own hands over the
 * text its author wrote, so the same chart read "When is 2024-01-15" on its
 * own and "When is 1/15/2024" once embedded. Parsed here the way Vega
 * parses it, it reads the same both ways, on the same day. `Date.parse`
 * takes a date written without a time as midnight UTC, and a date and time
 * written without a zone as the reader's local time, and so does Vega.
 *
 * A field is left as written when the data declares a parse of its own for
 * it (a `date:'%d/%m/%Y'` pattern, say), or none at all (`parse: null`), or
 * when any of its values is text that is not an ISO date, or not a real one
 * (`2024-13-45`). Rows from a compiled view hold no such text and come back
 * as they are.
 *
 * @param rows - The layer's rows
 * @param encoding - The layer's encoding
 * @param data - The layer's `data`, for its `format.parse`
 * @returns The rows to read
 */
function withParsedDates(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  data: unknown,
): Record<string, unknown>[] {
  const format = (data as { format?: { parse?: unknown } } | null | undefined)?.format;
  if (format?.parse === null)
    return rows;
  const declared = (format?.parse ?? {}) as Record<string, unknown>;
  const fields = new Set<string>();
  for (const [key, channel] of Object.entries(encoding) as [string, VegaLiteChannelDef | undefined][]) {
    // `x2` and `y2` take the type of the channel whose far end they are.
    const typed = key === 'x2' || key === 'y2' ? encoding[key[0] as 'x' | 'y'] : channel;
    const field = channel?.field;
    if (typeof field !== 'string' || (typed?.type !== 'temporal' && typed?.timeUnit == null))
      continue;
    if (field in declared && declared[field] !== 'date')
      continue;
    fields.add(field);
  }
  const instant = (value: unknown): number => typeof value === 'string' && ISO_DATE.test(value) ? Date.parse(value) : Number.NaN;
  const parsed = [...fields].filter(field =>
    rows.some(row => typeof row[field] === 'string')
    && rows.every(row => typeof row[field] !== 'string' || Number.isFinite(instant(row[field]))));
  if (parsed.length === 0)
    return rows;
  return rows.map((row) => {
    const next = { ...row };
    for (const field of parsed) {
      if (typeof row[field] === 'string')
        next[field] = instant(row[field]);
    }
    return next;
  });
}

/** A day in milliseconds. */
const DAY_MS = 86_400_000;

/**
 * Note each temporal field of a layer whose dates are drawn on the day
 * before the one written (#1751).
 *
 * Vega-Lite reads a date written without a time (`"2024-01-15"`) as
 * midnight UTC and draws it in the reader's zone, so west of Greenwich the
 * axis, and the announcement, say the evening before. That is what the
 * chart draws, and it is read as drawn; the author is told, since the day
 * the reader hears is not the one written. A field is noted when every one
 * of its values is an instant at midnight UTC, the axis is drawn in the
 * reader's zone (no `utc` scale or `utc…` time unit), and the reader's zone
 * puts one of them on another day. East of Greenwich, as in Asia/Kolkata,
 * midnight UTC falls on the day written, and nothing is noted.
 *
 * An aggregate's rows keep only a time unit's column, so where no row
 * carries the field its inline values are looked at instead.
 *
 * @param rows - The layer's rows, with its ISO dates parsed
 * @param encoding - The layer's encoding, as the spec declares it
 * @param data - The layer's `data`
 */
function noteDatesDrawnEarly(rows: Record<string, unknown>[], encoding: VegaLiteEncoding, data: unknown): void {
  for (const key of ['x', 'y'] as const) {
    const format = temporalFormat(encoding[key]);
    if (format === undefined || format.dateOptions?.timeZone === 'UTC')
      continue;
    // `x2` and `y2` are drawn on the axis of the channel whose far end they are.
    for (const field of [encoding[key]?.field, encoding[`${key}2`]?.field]) {
      if (typeof field !== 'string' || datesDrawnEarly.has(field))
        continue;
      const instants = writtenInstants(rows, field, encoding, data);
      const drawnEarly = instants !== null && instants.some((instant) => {
        const drawn = new Date(instant);
        return drawn.getDate() !== drawn.getUTCDate();
      });
      if (drawnEarly)
        datesDrawnEarly.set(field, instants[0]);
    }
  }
}

/**
 * A temporal field's values as instants, or `null` when there is none or one
 * is not an instant at midnight UTC.
 *
 * @param rows - The layer's rows, with its ISO dates parsed
 * @param field - The field
 * @param encoding - The layer's encoding
 * @param data - The layer's `data`, for its inline values
 * @returns The instants, or `null`
 */
function writtenInstants(
  rows: Record<string, unknown>[],
  field: string,
  encoding: VegaLiteEncoding,
  data: unknown,
): number[] | null {
  let values = rows.map(row => row[field]).filter(value => value != null);
  if (values.length === 0) {
    const inline = (data as { values?: unknown } | null | undefined)?.values;
    const written = Array.isArray(inline)
      ? inline.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object')
      : [];
    values = withParsedDates(written, encoding, data).map(row => row[field]).filter(value => value != null);
  }
  const instants = values.map(parsedInstant);
  if (instants.length === 0 || instants.some(instant => instant === null || instant % DAY_MS !== 0))
    return null;
  return instants as number[];
}

/**
 * Say once for a chart which temporal fields are drawn, and announced, on
 * the day before the one written (see {@link noteDatesDrawnEarly}), and the
 * two ways to keep the day. A chart read again after a redraw is not warned
 * about again.
 *
 * @param spec - The chart's spec
 */
function warnDatesDrawnEarly(spec: VegaLiteSpec): void {
  if (datesDrawnEarly.size === 0 || warnedDatesDrawnEarly.has(spec))
    return;
  warnedDatesDrawnEarly.add(spec);
  const [field, instant] = [...datesDrawnEarly][0];
  const fields = [...datesDrawnEarly.keys()].map(name => `"${name}"`).join(', ');
  const written = new Date(instant).toISOString().slice(0, 10);
  const drawn = new Date(instant).toLocaleDateString('en-US');
  console.warn(
    `[maidr/vegalite] The dates of ${fields} all fall at exactly midnight UTC, as a date written without a time `
    + `("${written}") does, so in this time zone they are drawn and read on the day before: ${written} in `
    + `"${field}" is drawn, and announced, as ${drawn}. To keep the day, write each date with a local time and `
    + `no zone ("${written}T00:00:00") or use a utc scale (scale: { type: 'utc' }). See docs/vegalite.md, `
    + '"Dates and times".',
  );
}

/** A value Vega has parsed as a time, as epoch milliseconds, or `null`. */
function parsedInstant(value: unknown): number | null {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : null;
  return null;
}

/** A position on a temporal axis as epoch milliseconds, or `null`. */
function instantOf(value: unknown): number | null {
  // A category is carried as text; an instant among them is its digits.
  // Text the spec's author wrote never gets here as digits: see
  // {@link holdsWrittenTimes}.
  if (typeof value === 'string' && /^-?\d+$/.test(value))
    return Number(value);
  return parsedInstant(value);
}

/**
 * Whether a layer's rows hold text where a temporal channel reads its
 * position.
 *
 * A compiled view hands a temporal field over parsed, as a number. A spec
 * converted on its own hands over what its author wrote, and a year written
 * as text ("2024") is all digits, which is also how a converter writes an
 * instant it carries as a category: the year was announced as two seconds
 * past the start of 1970. Such a layer's times are read as they are written.
 *
 * @param rows - The layer's rows
 * @param encoding - The layer's encoding
 * @returns Whether a temporal position is still text
 */
function holdsWrittenTimes(rows: Record<string, unknown>[], encoding: VegaLiteEncoding): boolean {
  return [encoding.x, encoding.y].some((channel) => {
    const field = channel?.field;
    return typeof field === 'string'
      && temporalFormat(channel) !== undefined
      && rows.some(row => typeof row[field] === 'string');
  });
}

/** An axis without its date format. */
function withoutDateFormat<T extends { format?: AxisFormat } | undefined>(axis: T): T {
  if (axis?.format?.type !== 'date')
    return axis;
  const { format: _unread, ...rest } = axis;
  return rest as T;
}

/**
 * A layer whose temporal axes hold instants: the positions under each such
 * axis as numbers, which is what a date format reads.
 *
 * The format travels with the axis from {@link getAxisConfig}, through every
 * swap a layer type makes. Here it is kept only where it can be honoured: on
 * `x` and `y`, of a layer whose positions under that key are all instants. A
 * layer that holds anything else there, or nothing, reads as it did.
 *
 * @param layer - A converted layer
 * @returns The layer to emit
 */
function readTemporalAxes(layer: MaidrLayer): MaidrLayer {
  const axes = layer.axes;
  if (axes === undefined)
    return layer;
  const kept: Record<string, AxisConfig | undefined> = { ...axes };
  let data: unknown = layer.data;
  let changed = false;
  for (const [key, axis] of Object.entries(axes) as [string, AxisConfig | undefined][]) {
    if (axis?.format?.type !== 'date')
      continue;
    changed = true;
    if (layer.type === TraceType.BOX) {
      // A box is named, not placed: nothing reads its name through the axis.
      if (key === (layer.orientation === Orientation.HORIZONTAL ? 'y' : 'x'))
        data = withBoxesNamed(data, axis.format);
      kept[key] = withoutDateFormat(axis);
      continue;
    }
    const read = key === 'x' || key === 'y' ? withInstantsUnder(data, instantKeys(layer, key)) : undefined;
    if (read === undefined || layer.type === TraceType.HISTOGRAM) {
      kept[key] = withoutDateFormat(axis);
      continue;
    }
    data = read;
    // A gantt's intervals are then lengths of time, counted in milliseconds,
    // which is how the trace is told to read them as days and hours and not
    // as a number ("Length is 345,600,000").
    if (layer.type === TraceType.GANTT)
      data = { unit: 'ms', ...(data as object) };
  }
  return changed ? { ...layer, axes: kept as MaidrLayer['axes'], data: data as MaidrLayer['data'] } : layer;
}

/**
 * A box plot's boxes, each named by the date its category is.
 *
 * A box by month carries the month as an instant, which was announced as
 * its digits ("Month is 1325397600000"). It is named as the axis's format
 * writes it ("January"), when every box's name is an instant.
 *
 * @param data - The layer's boxes
 * @param format - The category axis's date format
 * @returns The boxes to emit
 */
function withBoxesNamed(data: unknown, format: AxisFormat): unknown {
  if (!Array.isArray(data))
    return data;
  const boxes = data as { z?: unknown }[];
  const instants = boxes.map(box => instantOf(box.z));
  if (boxes.length === 0 || instants.includes(null))
    return data;
  const written = new Intl.DateTimeFormat('en-US', format.dateOptions);
  return boxes.map((box, i) => ({ ...box, z: written.format(instants[i] as number) }));
}

/**
 * The keys a layer's data holds one axis's positions under.
 *
 * A gantt keeps its times in each interval's two ends, on the axis its bars
 * run along, and names its lanes under `x` whichever way it is drawn: read
 * under `x`, a lane called "1" was taken for an instant and one called
 * "Design" took the date format off the times.
 *
 * @param layer - The layer
 * @param axis - Which axis
 * @returns The keys, none when the layer keeps no positions on that axis
 */
function instantKeys(layer: MaidrLayer, axis: 'x' | 'y'): readonly string[] {
  if (layer.type !== TraceType.GANTT)
    return [axis];
  const timeAxis = layer.orientation === Orientation.HORIZONTAL ? 'x' : 'y';
  return axis === timeAxis ? ['start', 'end'] : [];
}

/**
 * A layer's data with every position under the given keys as its instant, in
 * new objects, or `undefined` when a position is not one or there is none.
 *
 * A position is a point's own field, or one entry of a list of labels (a
 * heatmap's `x` and `y`).
 *
 * @param data - The layer's data
 * @param keys - The keys
 * @returns The data to emit, or `undefined`
 */
function withInstantsUnder(data: unknown, keys: readonly string[]): unknown {
  let found = 0;
  let unread = false;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node))
      return node.map(walk);
    if (node === null || typeof node !== 'object' || node instanceof Date)
      return node;
    const holder = node as Record<string, unknown>;
    const held = keys.filter(key => key in holder);
    if (held.length === 0)
      return Object.fromEntries(Object.entries(holder).map(([name, value]) => [name, Array.isArray(value) ? walk(value) : value]));
    const read = { ...holder };
    for (const key of held) {
      const value = holder[key];
      const instants = (Array.isArray(value) ? value : [value]).map(instantOf);
      found += instants.length;
      if (instants.includes(null)) {
        unread = true;
        return holder;
      }
      read[key] = Array.isArray(value) ? instants : instants[0];
    }
    return read;
  };
  const read = walk(data);
  return found === 0 || unread ? undefined : read;
}

/**
 * The title a channel was **written** with, ignoring its field name.
 *
 * {@link getAxisLabel} falls back to the field, which is right almost
 * everywhere: the column a chart plots is usually what the axis is called.
 * It is wrong when the plotted column is an artefact of how the chart was
 * drawn rather than of what it measures — a parallel coordinates plot's
 * min-max normalisation, whose column is called `norm_val` and whose axis
 * the gallery spec hides.
 *
 * @param channel - The channel to read, when the spec declares one
 * @returns The authored title, or `undefined` when there is none
 */
function authoredLabel(channel?: VegaLiteChannelDef): string | undefined {
  if (channel?.axis && channel.axis.title != null)
    return channel.axis.title;
  return channel?.title;
}

/**
 * Read a layer's data from its compiled Vega **mark** dataset
 * (`layer_<N>_marks`), which Vega registers alongside the data pipelines.
 *
 * Every item in that dataset is a scenegraph mark instance carrying the
 * exact source row it was rendered from on `datum`, in DOM order. That
 * makes it the only source that is both correct per layer and aligned
 * with the highlight selectors.
 *
 * The name-based fallback in {@link resolveData} cannot do either. It
 * guesses pipeline names (`data_0`, `data_1`, …), but Vega-Lite numbers
 * those sequentially over the *whole* compiled spec, not per layer, and
 * skips indices for layers that need no transform. An Altair
 * `transform_density` + `alt.layer(...)` chart compiles to `data_1` /
 * `data_2` / `data_3` with no `data_0`, so the guesses land one dataset
 * short from layer 1 onward: layers 1 and 2 both draw the wrong series
 * and the last series never appears at all.
 *
 * @returns The layer's rows, or `undefined` when the dataset is absent or
 * does not look like mark items — in which case the caller falls back to
 * name guessing, preserving the previous behaviour. A dataset present but
 * holding zero items counts as absent for the same reason
 * {@link readViewDataset} gives: MAIDR core cannot navigate a zero-point
 * trace, so an empty result is not a usable answer. The cost is that a
 * layer which legitimately renders nothing takes the fallback and may show
 * another dataset's rows.
 */
function resolveMarkItemData(
  view: VegaView,
  markDatasetName: string,
): Record<string, unknown>[] | undefined {
  let items: unknown;
  try {
    items = view.data(markDatasetName);
  } catch {
    return undefined;
  }
  if (!Array.isArray(items) || items.length === 0)
    return undefined;

  const rows: Record<string, unknown>[] = [];
  for (const item of items) {
    const datum = (item as { datum?: unknown })?.datum;
    // Bail on the whole dataset rather than emitting a partial series:
    // dropping points would silently shorten the line.
    if (typeof datum !== 'object' || datum === null || Array.isArray(datum))
      return undefined;
    rows.push(datum as Record<string, unknown>);
  }
  return rows;
}

/** A mark of the drawn scenegraph, as far as the adapter reads one. */
interface SceneMark {
  marktype?: string;
  name?: string;
  items?: Array<{ datum?: unknown; items?: SceneMark[] }>;
}

/**
 * The rows a unit view's marks are drawn from, read off the view's
 * scenegraph.
 *
 * A concat child's marks are drawn inside its group, and their datasets are
 * out of `view.data()`'s reach, so its rows were found by guessing the name
 * of its data pipeline from its position. That guess goes wrong where the
 * children share the top-level data and each filters it: Vega-Lite numbers
 * their datasets from `data_1`, so the first child was read from the
 * unfiltered source and every other from the child before it. Each drawn
 * item carries the row it was drawn from, as a layered spec's
 * `layer_<i>_marks` dataset does. The marks of a series drawn one group
 * apiece share the name, and are read in turn: so are a layered line's,
 * area's or trail's, split into series, whose groups put its marks out of
 * `view.data()`'s reach the same way.
 *
 * Every panel of a facet draws marks of the same names, each inside its own
 * cell: an item of the facet's cell group, whose row holds the panel's
 * facet values. Given a panel's values, only the marks inside its cell are
 * read. The rows themselves need not hold the values: Vega-Lite splits the
 * rows into panels before a layer aggregates them, so an aggregated layer's
 * rows do not.
 *
 * @param view - The compiled view
 * @param unit - The compiled name of the unit view whose marks are read, such
 * as `concat_0` or `layer_1` (see `names.ts`)
 * @param panel - A facet panel's values, field by field, to read its marks alone
 * @param cellGroup - The compiled name of the group whose items are the
 * facet's panels
 * @param emptyWhenDrawn - Whether marks drawn with no item give no rows
 * rather than `undefined`, as they always do in a facet's panel
 * @returns The rows in drawn order, or `undefined` when no mark of that name
 * is drawn or one of its items carries no row
 */
function resolveSceneMarkData(
  view: VegaView,
  unit: string,
  panel?: ReadonlyArray<readonly [field: string, key: string]>,
  cellGroup = 'cell',
  emptyWhenDrawn = panel !== undefined,
): Record<string, unknown>[] | undefined {
  let root: unknown;
  try {
    root = view.scenegraph?.()?.root;
  } catch {
    return undefined;
  }
  const markName = compiledName(unit, 'marks');
  const found: SceneMark[] = [];
  // A line, area or trail split into series is drawn one group per series
  // inside the view's `pathgroup`, which holds no group, and so no mark of
  // this name, where it draws nothing.
  const seriesGroup = compiledName(unit, 'pathgroup');
  let seriesGroups = 0;
  const walk = (mark: SceneMark): void => {
    if (mark.name === markName) {
      found.push(mark);
      return;
    }
    if (mark.marktype !== 'group')
      return;
    if (mark.name === seriesGroup)
      seriesGroups++;
    for (const item of mark.items ?? []) {
      if (panel && mark.name === cellGroup && !isPanel(item.datum, panel))
        continue;
      for (const child of item.items ?? [])
        walk(child);
    }
  };
  if (typeof root === 'object' && root !== null)
    walk(root as SceneMark);

  const rows: Record<string, unknown>[] = [];
  for (const mark of found) {
    for (const item of mark.items ?? []) {
      const datum = item.datum;
      if (typeof datum !== 'object' || datum === null || Array.isArray(datum))
        return undefined;
      rows.push(datum as Record<string, unknown>);
    }
  }
  // A mark drawn in a facet's panel with no item draws nothing there, which
  // a filter of its layer's own does to the panels it keeps out.
  if (emptyWhenDrawn && (found.length > 0 || seriesGroups > 0))
    return rows;
  return rows.length > 0 ? rows : undefined;
}

/**
 * Whether a facet cell's row is that of the panel with these values.
 *
 * @param datum - The cell's row
 * @param panel - The panel's values, field by field
 * @returns True when the cell is the panel's
 */
function isPanel(datum: unknown, panel: ReadonlyArray<readonly [field: string, key: string]>): boolean {
  if (typeof datum !== 'object' || datum === null)
    return false;
  const row = datum as Record<string, unknown>;
  return panel.every(([field, key]) => String(row[field]) === key);
}

/**
 * The rows a unit view's marks are drawn from inside a facet's panel, or none
 * when it is a composite mark whose parts are drawn there with no item.
 *
 * An `errorband`, a `boxplot` or an `errorbar` is a layer of its parts, drawn
 * a level or more down (`<unit>_layer_<k>_marks`), so no mark of the unit's
 * own name is drawn, and its rows were read from its dataset narrowed to the
 * panel. Vega-Lite splits the rows into panels before a layer's filter runs,
 * so a filter that keeps the mark out of a panel leaves its parts there with
 * no item, while its dataset still holds the panel's rows.
 *
 * @param view - The compiled view
 * @param unit - The unit view's compiled name
 * @param panel - The panel's values, field by field
 * @param cellGroup - The compiled name of the group whose items are the
 * facet's panels
 * @returns The rows in drawn order, none when the unit's composite parts draw
 * nothing in the panel, or `undefined` when neither is drawn
 */
function panelMarkRows(
  view: VegaView,
  unit: string,
  panel: ReadonlyArray<readonly [field: string, key: string]>,
  cellGroup: string | undefined,
): Record<string, unknown>[] | undefined {
  const own = resolveSceneMarkData(view, unit, panel, cellGroup);
  if (own)
    return own;
  let root: unknown;
  try {
    root = view.scenegraph?.()?.root;
  } catch {
    return undefined;
  }
  const prefix = compiledName(unit, 'layer_');
  let parts = 0;
  let items = 0;
  const walk = (mark: SceneMark): void => {
    if (mark.name?.startsWith(prefix) && mark.name.endsWith('_marks') && mark.marktype !== 'group') {
      parts++;
      items += mark.items?.length ?? 0;
      return;
    }
    if (mark.marktype !== 'group')
      return;
    for (const item of mark.items ?? []) {
      if (mark.name === (cellGroup ?? 'cell') && !isPanel(item.datum, panel))
        continue;
      for (const child of item.items ?? [])
        walk(child);
    }
  };
  if (typeof root === 'object' && root !== null)
    walk(root as SceneMark);
  return parts > 0 && items === 0 ? [] : undefined;
}

/**
 * Enumerate every dataset registered on a compiled Vega view, keyed by name.
 *
 * Two traps here, both silent, both validated against vega 6.3.1:
 *
 * 1. `getState`'s `data` option is a **predicate** — `(name, object) =>
 *    boolean` — not a boolean. Passing `true` makes Vega throw
 *    `options.data is not a function`.
 * 2. The values it returns are Vega's internal state descriptors, **not
 *    rows**. `getState(...).data.data_2` is `{}`; only
 *    `view.data('data_2')` yields the records.
 *
 * So this returns names only. Anything that reads a value off `getState`
 * and tests it with `Array.isArray` silently finds nothing.
 *
 * @returns Every registered dataset name, or `[]` when the view exposes no
 * usable `getState`.
 */
function getViewDatasetNames(view: VegaView): string[] {
  try {
    const stateGetter = view.getState;
    if (typeof stateGetter !== 'function')
      return [];
    const datasets = stateGetter.call(view, { data: () => true })?.data;
    return datasets && typeof datasets === 'object' ? Object.keys(datasets) : [];
  } catch (error) {
    // Degrading to "no datasets" is the safe direction, but it is also how
    // the `{ data: true }` bug above stayed invisible for so long. A view
    // that has `getState` and still throws is unexpected, so say so rather
    // than let a future regression here look like an empty chart.
    console.warn(
      '[maidr/vegalite] view.getState() failed; falling back to dataset '
      + 'name guessing.',
      error,
    );
    return [];
  }
}

/**
 * Fetch a dataset's rows by name, or `undefined` when it holds none.
 *
 * Pairs with {@link getViewDatasetNames}: enumeration gives names, this
 * gives rows. Vega rejects names outside the current scope by throwing.
 *
 * A zero-row dataset is deliberately reported the same as a missing one,
 * so callers fall through rather than adopt it. MAIDR core cannot navigate
 * a zero-point trace — `buildFacetMaidr` drops such layers outright for
 * that reason — so an empty result is not a usable answer here. The cost is
 * that a layer which legitimately renders nothing takes the fallback and
 * may show another dataset's rows instead of being empty; that trade is
 * pre-existing and is exercised by the fallback tests.
 */
function readViewDataset(
  view: VegaView,
  name: string,
): Record<string, unknown>[] | undefined {
  try {
    const rows = view.data(name);
    return Array.isArray(rows) && rows.length > 0 ? rows : undefined;
  } catch {
    return undefined;
  }
}

/**
 * True for compiled-Vega dataset names that hold layout / legend / header
 * internals rather than chart data. Facet compilations register
 * `row_domain` / `column_domain` / `facet_domain*`, header / footer group
 * datasets, and the `cell` scenegraph dataset; repeat compilations
 * register one `<childName>_group` dataset per cell.
 */
function isInternalDatasetName(name: string): boolean {
  return name === 'root'
    || name === 'cell'
    || name.endsWith('_domain')
    || name.includes('_domain_')
    || name.endsWith('_group')
    || name.endsWith('_header')
    || name.endsWith('_footer')
    || name.includes('-title');
}

/**
 * True when a dataset row is a Vega scenegraph item (group mark instance)
 * rather than a plain data record. Scenegraph items carry `mark` /
 * `bounds` bookkeeping fields that no user dataset would have together.
 */
function isSceneGraphRow(row: Record<string, unknown>): boolean {
  return 'mark' in row && 'bounds' in row && 'items' in row;
}

/**
 * Whether a dataset's rows expose every column a layer needs.
 *
 * @param rows - The candidate rows
 * @param fields - The columns the layer reads, or `undefined` to accept any
 * @returns True when the dataset is usable
 */
function rowsCarryFields(
  rows: Record<string, unknown>[],
  fields?: readonly string[],
): boolean {
  if (!fields || fields.length === 0)
    return true;
  return rows.length > 0 && fields.every(field => field in rows[0]);
}

/**
 * The columns a layer reads from its rows under the names its encoding gives
 * them.
 *
 * Every positional and colour channel bound to a field, unless it aggregates,
 * bins or time-units the field: Vega-Lite writes those results to a column of
 * another name (`sum_d`, `bin_maxbins_10_v`, `month_date`), so the rows need
 * not carry the field's own. A nested field (`a.b`, `a[0]`) is left out too,
 * since it names a path into a row rather than one of its keys.
 *
 * The columns only have to tell a child's own table from a sibling's, which
 * the fields it is drawn by do; the channels that size, shape or offset its
 * marks are not needed for that and are not required.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The columns the layer's rows have to carry
 */
function columnsReadAsIs(encoding: VegaLiteEncoding): string[] {
  const columns: string[] = [];
  for (const channel of [encoding.x, encoding.y, encoding.color, encoding.fill]) {
    const field = channel?.field;
    if (typeof field !== 'string' || field.length === 0 || /[.[\]\\]/.test(field))
      continue;
    if (channel?.aggregate != null || channel?.bin || channel?.timeUnit != null)
      continue;
    columns.push(field);
  }
  return columns;
}

/**
 * Give each layer of a layered spec its parent's data, where it has none.
 *
 * Vega-Lite's own resolution rule: a layer uses its own `data` when it
 * declares one and the enclosing spec's otherwise. The specs are rewritten
 * rather than the rule being applied at every point that reads data,
 * because `resolveData` is reached from several places -- per-layer
 * conversion, and the paired lollipop/dumbbell pass on either side of it --
 * and each would otherwise need the parent threaded to it separately.
 *
 * @param layers - The layered spec's children
 * @param parentData - The `data` of the spec enclosing them
 * @returns The children, each carrying data it can resolve
 */
function inheritData(
  layers: readonly VegaLiteSpec[],
  parentData: VegaLiteSpec['data'],
): VegaLiteSpec[] {
  if (parentData == null)
    return [...layers];
  return layers.map(layer =>
    layer.data == null ? { ...layer, data: parentData } : layer);
}

/**
 * Resolve the data array for a layer.
 *
 * Tries the compiled Vega view first (more accurate since it includes
 * aggregations, filters, and other transforms), then falls back to the
 * spec's inline data.
 *
 * `requiredFields` narrows the guesses to datasets that actually carry the
 * columns the layer reads. The name guessing below is ordered by layer
 * index, which is wrong whenever a spec's pipelines do not line up with its
 * layers — the gallery's parallel coordinates chart is layer 1 and its rows
 * are in `data_0`, while `data_1` holds the axis rules' row counts, so the
 * unfiltered guess hands the polylines a two-column table of tallies. A
 * caller that knows which columns must be present says so; every other
 * caller keeps the previous first-non-empty behaviour.
 */
function resolveData(
  spec: VegaLiteSpec,
  layerIndex: number,
  view?: VegaView,
  markDatasetName?: string,
  requiredFields?: readonly string[],
  scene?: { units: readonly string[]; requiredFields: readonly string[] },
): Record<string, unknown>[] {
  // Exact path first: a layer's own mark dataset. See
  // `resolveMarkItemData` — the name-guessing below is a fallback.
  if (view && markDatasetName) {
    const markRows = resolveMarkItemData(view, markDatasetName);
    if (markRows && rowsCarryFields(markRows, requiredFields))
      return markRows;
  }
  // The layer's marks, read where they are drawn, as the first of the unit
  // views that draws them and carries the columns asked of it. See
  // `resolveSceneMarkData`.
  if (view && scene) {
    for (const unit of scene.units) {
      const drawnRows = resolveSceneMarkData(view, unit);
      if (drawnRows && rowsCarryFields(drawnRows, scene.requiredFields))
        return drawnRows;
    }
  }

  // Common Vega dataset names produced by the VL compiler.
  // Include layer-specific dataset names for composite specs.
  const datasetNames = [
    `data_${layerIndex}`,
    'data_0',
    'source_0',
    `data_${layerIndex + 1}`,
    'data_1',
    'source',
    'data_2',
  ];
  if (view) {
    for (const name of datasetNames) {
      try {
        const rows = view.data(name);
        if (rows && rows.length > 0 && rowsCarryFields(rows, requiredFields))
          return rows;
      } catch {
        // dataset may not exist — try next
      }
    }

    // Fallback: enumerate every dataset on the compiled view and return
    // the first non-empty one whose rows look like records. This catches
    // Vega-generated names we don't know about (e.g. `bin_maxbins_10_value`,
    // `data_3`, internal aggregation outputs for histograms).
    //
    // Known limitation: this fallback returns the FIRST matching dataset,
    // and verifies its rows expose the encoded fields only when the
    // caller names the fields it needs (`requiredFields`: a parallel
    // coordinates fold, a concat or repeat child). For single-source
    // specs (the common case) the only non-empty dataset is the user's
    // data, and the fallback is correct. For specs with multiple stages
    // (joins, lookups, filtered branches, separate datasets per layer)
    // this can pick an upstream/intermediate dataset and silently
    // produce mismatched announcements. We do NOT filter by every
    // encoding field name, because Vega legitimately renames fields
    // after binning (e.g. `value` → `bin_maxbins_10_value`); a stricter
    // check would break histograms. A field-aware redesign that
    // recognises bin/aggregate transforms is tracked as a follow-up.
    for (const name of getViewDatasetNames(view)) {
      // Skip the names we already tried above.
      if (datasetNames.includes(name))
        continue;
      // Faceted / repeated compilations register layout-internal
      // datasets (facet/row/column domains, headers, footers, and
      // per-group scenegraph items like `cell` or `child__*_group`)
      // that hold no chart data. Skip them by name pattern, and skip
      // any dataset whose rows are scenegraph items rather than
      // data records.
      if (isInternalDatasetName(name))
        continue;
      const rows = readViewDataset(view, name);
      if (rows && typeof rows[0] === 'object' && rows[0] !== null
        && !isSceneGraphRow(rows[0]) && rowsCarryFields(rows, requiredFields)) {
        return rows;
      }
    }
  }

  // Inline data fallback.
  if (spec.data && typeof spec.data === 'object') {
    const d = spec.data as { values?: Record<string, unknown>[] };
    if (Array.isArray(d.values))
      return d.values;
  }

  console.warn(
    `[maidr/vegalite] Could not resolve dataset for layer index ${layerIndex}. `
    + `Tried names: ${datasetNames.join(', ')}`,
  );
  return [];
}

// ---------------------------------------------------------------------------
// DOM-order mapping
// ---------------------------------------------------------------------------

/**
 * Map a segmented MAIDR trace type to the `domMapping` hint that tells
 * `SegmentedTrace.mapToSvgElements` how Vega-Lite laid out the bars in
 * the SVG.
 *
 * Vega-Lite renders:
 *   - **Stacked / normalised** bars in **series-major** order: every
 *     bar of the first colour is emitted first, then every bar of the
 *     second colour, etc. → `{ order: 'row' }` so iteration is
 *     row-major over `data[seriesIndex][barIndex]`.
 *   - **Dodged** bars in **subject-major** order: for each x-axis
 *     subject, every series bar is emitted in turn (interleaved). →
 *     `{ order: 'column', groupDirection: 'forward' }` so iteration is
 *     column-major and walks the series top-to-bottom in our 2D data.
 *
 * The detection mirrors the proven pattern in
 * `src/adapters/d3/binders/segmented.ts`. A caller can override the
 * detection by passing `domOrder` in {@link VegaLiteToMaidrOptions}.
 */
function determineDomMapping(
  traceType: TraceType,
  override?: 'series-major' | 'subject-major',
): { order: 'row' | 'column'; groupDirection?: 'forward' | 'reverse' } {
  const order = override
    ?? (traceType === TraceType.DODGED ? 'subject-major' : 'series-major');
  return order === 'series-major'
    ? { order: 'row' }
    : { order: 'column', groupDirection: 'forward' };
}

// ---------------------------------------------------------------------------
// Data extraction per chart type
// ---------------------------------------------------------------------------

/**
 * Read a channel's value from a compiled Vega row, accounting for the
 * name-mangling Vega-Lite applies to aggregated fields.
 *
 * Vega-Lite compiles an aggregate encoding such as
 * `{ aggregate: 'mean', field: 'b' }` into an output column named
 * `<op>_<field>` (e.g. `mean_b`), so the raw field name (`b`) is absent
 * from the aggregated dataset. Count aggregates without an explicit field
 * instead emit the synthetic `__count` column.
 *
 * Lookup order: the explicit field FIRST (source of truth when present),
 * then the `<aggregate>_<field>` compiled name, then `__count`.
 *
 * @returns The resolved value, or `undefined` when no candidate is present.
 */
function readEncodedValue(
  row: Record<string, unknown>,
  channel: VegaLiteChannelDef | undefined,
  field: string,
): unknown {
  if (row[field] != null)
    return row[field];
  const aggregate = channel?.aggregate;
  if (aggregate != null && row[`${aggregate}_${field}`] != null)
    return row[`${aggregate}_${field}`];
  return (row as Record<string, unknown>).__count;
}

/**
 * Read one bar per row: a category and the magnitude drawn for it.
 *
 * `isHorizontal` decides which channel is which, defaulting to the
 * quantitative-x test the rest of the file uses. A dot plot passes its own
 * answer: it is identified by which channel is a *category*, so a value
 * channel whose type the spec leaves for Vega-Lite to infer still lands on
 * the value side.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @param isHorizontal - Whether the magnitude rides x rather than y
 * @returns One point per row, in data-flow order
 */
function extractBarData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  isHorizontal: boolean = isHorizontalEncoding(encoding),
): BarPoint[] {
  const xField = encoding.x?.field ?? 'x';
  const yField = encoding.y?.field ?? 'y';

  // Keep data in input/data-flow order. The DOM emitted by Vega follows
  // this order. For simple bars the renderer sorts visually (Vega
  // alphabetises nominal axes by default); we re-sort the actual SVG
  // children in the bind step so querySelectorAll order matches what
  // the user sees, keeping highlight indices aligned with data indices.
  //
  // Vega-Lite emits a synthetic `__count` field whenever the channel uses
  // `aggregate: 'count'` without an explicit `field`. extractHistogramData
  // already handles this on its yVal lookup; the same fallback is needed
  // here for count-only bar plots.
  //
  // Lookup order: explicit field FIRST, `__count` only as fallback. If the
  // user supplies an explicit field, that field is the source of truth even
  // when Vega happens to also denormalise `__count` onto the row (e.g. via
  // a joinaggregate transform). `__count` is consulted only when the named
  // field is absent or nullish, which is exactly the count-aggregate case.
  return rows.map((row) => {
    if (isHorizontal) {
      return {
        x: Number(readEncodedValue(row, encoding.x, xField) ?? 0),
        y: String(row[yField] ?? ''),
      };
    }
    return {
      x: String(row[xField] ?? ''),
      y: Number(readEncodedValue(row, encoding.y, yField) ?? 0),
    };
  });
}

/**
 * Read one slice per row: the colour channel names it, `theta` measures it.
 *
 * Rows stay in dataset order, which for an arc mark IS the drawn order — the
 * `stack` transform Vega-Lite compiles a `theta` encoding into computes each
 * slice's start and end angle without reordering the rows it reads. So no
 * visual-order pass is needed at bind time the way simple bars need one: slice
 * k is already wedge k.
 */
function extractPieData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): PiePoint[] {
  const labelChannel = encoding.color ?? encoding.fill;
  const labelField = labelChannel?.field ?? 'category';
  const thetaField = encoding.theta?.field ?? 'theta';

  return rows.map(row => ({
    x: String(row[labelField] ?? ''),
    y: Number(readEncodedValue(row, encoding.theta, thetaField) ?? 0),
  }));
}

/**
 * Read one spoke per row: a category and the radius drawn for it.
 *
 * A polar area is a radar with wedges instead of an outline, so the payload
 * is a radar's — a single series of `{x, y}` — and `RadarTrace` reads the
 * categories round the circle. One series, because a coxcomb draws one
 * wedge per category rather than one ring per group; a spec that groups its
 * wedges by colour still names each wedge with that colour value, which is
 * what the label channel below picks up.
 *
 * Rows stay in dataset order for the reason {@link extractPieData} gives:
 * the `stack` transform behind a `theta` encoding computes angles without
 * reordering, so wedge k is row k.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns One series of spokes, ready for a radar reading
 */
function extractPolarAreaData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): LinePoint[][] {
  // The colour channel names the wedges when there is one; failing that the
  // angular channel does, which is what a spec that lays its categories out
  // by `theta` alone uses.
  const labelChannel = encoding.color ?? encoding.fill ?? encoding.theta;
  const labelField = labelChannel?.field ?? 'category';
  const radiusField = encoding.radius?.field ?? 'radius';

  return [rows.map(row => ({
    x: String(row[labelField] ?? ''),
    y: Number(readEncodedValue(row, encoding.radius, radiusField) ?? 0),
  }))];
}

function extractHistogramData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  isHorizontal: boolean,
): HistogramPoint[] {
  const xField = encoding.x?.field ?? 'x';
  const yField = encoding.y?.field ?? 'y';
  // `binY` is the same figure on its side, so every lookup below is taken
  // from the channel that carries the bins rather than from x. Reading the
  // bin columns off x for a `binY` spec finds none of them, and every bin
  // then falls back to the count's own extent — measured, "0 through 1" for
  // all of them (#1209).
  const binField = isHorizontal ? yField : xField;
  const countChannel = isHorizontal ? encoding.x : encoding.y;
  const countField = isHorizontal ? xField : yField;

  const { start: binStart, end: binEnd } = binColumns(rows, binField);

  return rows.map((row) => {
    const binMin = Number((binStart ? row[binStart] : undefined) ?? row[binField] ?? 0);
    const binMax = Number((binEnd ? row[binEnd] : undefined) ?? binMin + 1);
    // Lookup order: explicit field FIRST, `__count` only as fallback. See
    // the matching note in `extractBarData` for why explicit fields win.
    const count = Number(readEncodedValue(row, countChannel, countField) ?? 0);

    // `Histogram` takes the bin bounds from the axis the bins run along and
    // the count from the other, so the horizontal payload is the vertical one
    // transposed rather than a differently labelled copy of it.
    return isHorizontal
      ? {
          x: count,
          y: `${binMin}-${binMax}`,
          xMin: 0,
          xMax: count,
          yMin: binMin,
          yMax: binMax,
        }
      : {
          x: `${binMin}-${binMax}`,
          y: count,
          xMin: binMin,
          xMax: binMax,
          yMin: 0,
          yMax: count,
        };
  });
}

/**
 * The columns a binned field's bins are under in the compiled rows.
 *
 * Vega-Lite compiles a binned field to two columns named after the bin's
 * parameters, `bin_maxbins_10_<field>` and `bin_maxbins_10_<field>_end` by
 * default, and drops the field itself from an aggregated row. The parameters
 * vary, so the names are found from the first row's keys.
 *
 * @param rows - The layer's rows
 * @param field - The binned field
 * @returns The start and end columns, each `undefined` when no row has it
 */
function binColumns(
  rows: Record<string, unknown>[],
  field: string,
): { start?: string; end?: string } {
  if (rows.length === 0)
    return {};
  const keys = Object.keys(rows[0]);
  const startSuffix = `_${field}`;
  const endSuffix = `_${field}_end`;
  return {
    start: keys.find(k => k.startsWith('bin_') && k.endsWith(startSuffix) && !k.endsWith(endSuffix)),
    end: keys.find(k => k.startsWith('bin_') && k.endsWith(endSuffix)),
  };
}

/**
 * Whether a binned bar mark's bins run up the y axis rather than across x.
 *
 * Not {@link isHorizontalEncoding}: that separates a measured channel from a
 * naming one, and both of a histogram's channels are quantitative — the bins
 * as much as the count. What tells the two apart is the `bin`, which is on
 * exactly one of them.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns True when the bins are on y and the counts run along x
 */
function isBinnedHorizontally(encoding: VegaLiteEncoding): boolean {
  const isBinned = (channel: VegaLiteChannelDef | undefined): boolean =>
    channel?.bin != null && channel.bin !== false;
  return isBinned(encoding.y) && !isBinned(encoding.x);
}

function extractSegmentedData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): SegmentedPoint[][] {
  const xField = encoding.x?.field ?? 'x';
  const yField = encoding.y?.field ?? 'y';
  const colorField = encoding.color?.field ?? encoding.fill?.field ?? 'group';

  // Detect horizontal orientation the same way extractBarData does: when x
  // is the quantitative channel and y is the category, the bars run
  // horizontally (e.g. `y:{field:'variety',type:'nominal'}`,
  // `x:{field:'yield',type:'quantitative'}`).
  const xIsQuantitative = encoding.x?.type === 'quantitative'
    || encoding.x?.aggregate != null;
  const yIsQuantitative = encoding.y?.type === 'quantitative'
    || encoding.y?.aggregate != null;
  const isHorizontal = xIsQuantitative && !yIsQuantitative;

  // Group by fill value. Each group becomes a row in the 2D array.
  // Insertion order is preserved so navigation order follows Vega's
  // data-flow order. The MAIDR `SegmentedTrace.mapToSvgElements`
  // iterates the SVG DOM via `layer.domMapping` set by `convertLayerSpec`
  // — `{ order: 'row' }` for stacked/normalised (series-major DOM)
  // or `{ order: 'column', groupDirection: 'forward' }` for dodged
  // (subject-major DOM).
  //
  // For horizontal charts the value lives on x and the category on y, so
  // emit `{ x: value, y: category }` (mirroring extractBarData and the
  // chartjs adapter's `indexAxis: 'y'` handling); the core AbstractBarPlot
  // reads the value from `point.x` when `orientation` is HORIZONTAL.
  //
  // `readEncodedValue` resolves aggregate-mangled columns (e.g. `sum_yield`)
  // and the synthetic `__count` field; the explicit field wins when present.
  const groups = new Map<string, SegmentedPoint[]>();
  for (const row of rows) {
    const fill = String(row[colorField] ?? '');
    const pt: SegmentedPoint = isHorizontal
      ? {
          x: Number(readEncodedValue(row, encoding.x, xField) ?? 0),
          y: String(row[yField] ?? ''),
          z: fill,
        }
      : {
          x: String(row[xField] ?? ''),
          y: Number(readEncodedValue(row, encoding.y, yField) ?? 0),
          z: fill,
        };
    if (!groups.has(fill))
      groups.set(fill, []);
    groups.get(fill)!.push(pt);
  }

  return [...groups.values()];
}

/**
 * Whether a segmented bar's series sit either side of a baseline.
 *
 * No Vega-Lite spec says "diverging". A population pyramid is authored as
 * an ordinary stacked bar over a `calculate` that negates one side, and a
 * Likert chart the same way, so the only evidence is in the resolved
 * values — which is why this runs after extraction rather than in
 * {@link resolveTraceType}.
 *
 * The test is per **series**, not per value, and that is what keeps it off
 * ordinary stacked bars. A chart of profit by region where one region had
 * a bad quarter carries negatives too, but they sit inside a series that
 * is otherwise positive; a diverging chart's sides are whole series that
 * never cross the baseline. Both directions must be present, so a chart of
 * costs — every series negative — stays the stacked bar it is.
 *
 * Zeros belong to neither side and are ignored: a Likert response nobody
 * picked is not evidence about which way that response points.
 *
 * @param series - The segmented points, one inner array per series
 * @param isHorizontal - Whether the magnitude rides x rather than y
 * @returns True when every series keeps to one side and both are used
 */
function sidesDiverge(
  series: SegmentedPoint[][],
  isHorizontal: boolean,
): boolean {
  let growsPositive = false;
  let growsNegative = false;

  for (const points of series) {
    const values = points
      .map(point => Number(isHorizontal ? point.x : point.y))
      .filter(value => Number.isFinite(value) && value !== 0);
    if (values.length === 0)
      continue;
    const positive = values.every(value => value > 0);
    const negative = values.every(value => value < 0);
    if (!positive && !negative)
      return false;
    growsPositive ||= positive;
    growsNegative ||= negative;
  }

  return growsPositive && growsNegative;
}

/**
 * Whether a segmented layer's rows arrive one series at a time.
 *
 * Vega draws a bar per row in dataset order, so the row order *is* the DOM
 * order: rows grouped by series produce `[series0-all-categories,
 * series1-all-categories, …]`, and interleaved rows produce
 * `[category0-all-series, …]`. Which of the two a spec yields depends on
 * how its source data was written, not on what kind of bar it is — which
 * is why the adapter usually leaves `domMapping` for bind-time detection
 * against the rendered SVG rather than guessing from the trace type.
 *
 * @param rows - The layer's resolved rows, in dataset order
 * @param colorField - The column telling the series apart
 * @returns True when each series' rows are contiguous
 */
function rowsAreSeriesMajor(
  rows: Record<string, unknown>[],
  colorField: string,
): boolean {
  const started = new Set<string>();
  let current: string | undefined;
  for (const row of rows) {
    const series = String(row[colorField] ?? '');
    if (series === current)
      continue;
    if (started.has(series))
      return false;
    started.add(series);
    current = series;
  }
  return true;
}

/**
 * Whether a channel is named, by its field or its authored title, as the one
 * rate given -- case aside, and nothing else around it.
 *
 * @param channel - The channel, when the spec declares one
 * @param rate - The rate's name, in lower case
 * @returns True when the field or the title is exactly that name
 */
function namesRate(channel: VegaLiteChannelDef | undefined, rate: string): boolean {
  return [channel?.field, authoredLabel(channel)].some(name =>
    typeof name === 'string' && name.trim().toLowerCase() === rate);
}

/**
 * Whether a line layer draws a precision-recall curve: recall along x,
 * precision up y, both as fractions of one.
 *
 * Vega-Lite has no such mark -- scikit-learn's curve and TensorBoard's are
 * both drawn as a `line` over two columns -- so the axes are the only thing
 * that says so, and both have to: a channel named `recall` or titled
 * `Recall` on x and one named or titled `precision` on y, and neither
 * channel named for the other rate as well. The rows have to agree: every
 * point a number from 0 to 1 on both axes, unaggregated and unbinned, which
 * a rate is and a percentage or a count of positives is not. Anything less
 * keeps the line reading, which is never wrong about a line.
 *
 * Only that orientation. A chart with precision along x is drawn the other
 * way round from every precision-recall plot the grammar describes, and is
 * read as the line it is.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @param series - The line's points, one array per series
 * @returns True for a precision-recall curve
 */
function readsAsPrCurve(encoding: VegaLiteEncoding, series: LinePoint[][]): boolean {
  const { x, y } = encoding;
  if (!namesRate(x, 'recall') || !namesRate(y, 'precision')
    || namesRate(x, 'precision') || namesRate(y, 'recall')) {
    return false;
  }
  if (x?.aggregate != null || y?.aggregate != null || x?.bin || y?.bin)
    return false;
  const isRate = (value: unknown): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
  return series.length > 0 && series.every(points =>
    points.length > 0 && points.every(point => isRate(point.x) && isRate(point.y)));
}

/**
 * The rows a line layer drew, split into its series the way
 * {@link extractLineData} splits them, so a series' i-th row is its i-th
 * point.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns One array of rows per series, in drawn order
 */
function lineSeriesRows(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): Record<string, unknown>[][] {
  const colorField = encoding.color?.field ?? encoding.fill?.field;
  if (!colorField)
    return [rows];
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = String(row[colorField] ?? '');
    const group = groups.get(key);
    if (group)
      group.push(row);
    else
      groups.set(key, [row]);
  }
  return [...groups.values()];
}

/**
 * A line layer declared a precision-recall figure, read as one: the line's
 * own points, with the threshold each was scored at and the curve's baseline.
 *
 * The threshold is a column of the rows -- `threshold`, falling back to
 * `thresholds` and `cutoff`, or whatever the block names -- read per point.
 * `prevalence` and `ap` describe **one** curve, so they ride on the curve's
 * first point only when the layer draws one; a layer split into several
 * curves by colour (one per class, one-vs-rest) states one block for curves
 * whose positives are rarely equally common, and lending them all one
 * baseline would announce a gap above chance that is not there. Those are
 * reported and left out: a layer per curve can say each its own.
 *
 * @param lineData - The line's points, one array per curve
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @param declaration - The layer's block
 * @param seriesRef - How the author can find this layer
 * @returns The curves
 */
function declaredPrCurves(
  lineData: LinePoint[][],
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  declaration: PrCurveDeclaration,
  seriesRef: string,
): PrCurvePoint[][] {
  const seriesRows = lineSeriesRows(rows, encoding);
  let resolved = false;
  const curves = lineData.map((series, s) => series.map((point, i): PrCurvePoint => {
    const raw = resolveFieldRef<unknown>(seriesRows[s]?.[i], declaration.threshold, 'threshold');
    const threshold = typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
    resolved ||= threshold !== undefined;
    return {
      ...point,
      x: Number(point.x),
      ...(threshold === undefined ? {} : { threshold }),
    };
  }));

  const context = { adapter: DECLARATION_ADAPTER, seriesRef };
  if (declaration.threshold !== undefined && rows.length > 0 && !resolved)
    warnUnresolvedRef(context, declaration.threshold, 'threshold');

  const baseline = {
    ...(declaration.prevalence === undefined ? {} : { prevalence: declaration.prevalence }),
    ...(declaration.ap === undefined ? {} : { ap: declaration.ap }),
  };
  if (Object.keys(baseline).length === 0 || curves.length === 0)
    return curves;
  if (curves.length > 1) {
    console.warn(
      `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "pr_curve" on ${seriesRef} `
      + `gives prevalence or ap for a layer drawing ${curves.length} curves; `
      + `they describe one curve, so they are left out. Draw each curve as its own `
      + `layer to give each its own.`,
    );
    return curves;
  }
  if (curves[0].length > 0)
    curves[0][0] = { ...curves[0][0], ...baseline };
  return curves;
}

function extractLineData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): LinePoint[][] {
  const xField = encoding.x?.field ?? 'x';
  const yField = encoding.y?.field ?? 'y';
  const colorField = encoding.color?.field ?? encoding.fill?.field;

  if (colorField) {
    // Series order follows insertion order, which mirrors the order
    // Vega draws lines in the SVG. `buildLineSelectors` produces one
    // selector per series in the same order, keeping highlight indices
    // aligned.
    const groups = new Map<string, LinePoint[]>();
    for (const row of rows) {
      const key = String(row[colorField] ?? '');
      const pt: LinePoint = {
        x: (row[xField] ?? 0) as number | string,
        y: Number(readEncodedValue(row, encoding.y, yField) ?? 0),
        z: key,
      };
      if (!groups.has(key))
        groups.set(key, []);
      groups.get(key)!.push(pt);
    }
    return [...groups.values()];
  }

  const pts: LinePoint[] = rows.map(row => ({
    x: (row[xField] ?? 0) as number | string,
    y: Number(readEncodedValue(row, encoding.y, yField) ?? 0),
  }));
  return [pts];
}

/**
 * Read one polyline per observation across the folded variables.
 *
 * Two things separate this from {@link extractLineData}, and both are what
 * a parallel coordinates plot is.
 *
 * **The rows are grouped by `detail`, not by colour.** A row of this layer
 * is one *observation* — one penguin, one car — and the `detail` channel is
 * the only channel that identifies one. Grouped by colour instead, all
 * hundred-odd Adelie penguins would collapse into a single polyline
 * zig-zagging through every axis in turn.
 *
 * **The magnitude comes off the fold's own value column.** The gallery
 * recipe min-max normalises before plotting, because Vega-Lite has one y
 * scale and the variables do not share units — so the y channel reads
 * `norm_val`, and a layer built from it would announce every axis as a
 * number between 0 and 1. `ParallelTrace` derives each axis' extent from
 * the layer itself and pitches against it, which *is* that normalisation,
 * so handing it the raw folded values costs nothing and buys back the
 * units the reader is actually after. When no such column survives on the
 * rows, the y channel is read as it stands.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @param folded - The fold transform's output columns
 * @param folded.keyColumn - The column naming each variable
 * @param folded.valueColumn - The column carrying each variable's value
 * @returns One inner array per observation, in data-flow order
 */
function extractParallelData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  folded: { keyColumn: string; valueColumn: string },
): LinePoint[][] {
  const detailField = encoding.detail?.field ?? folded.keyColumn;
  // The colour channel is what names an observation in the reader's own
  // terms — a species, a manufacturer. The `detail` field is usually a
  // synthetic row counter (`window: [{op: 'count', as: 'index'}]` in the
  // gallery spec), which says nothing the row index does not already.
  const nameField = encoding.color?.field ?? encoding.fill?.field ?? detailField;
  const valueField = rows.some(row => row[folded.valueColumn] != null)
    ? folded.valueColumn
    : encoding.y?.field ?? 'y';

  const observations = new Map<string, LinePoint[]>();
  for (const row of rows) {
    const key = String(row[detailField] ?? '');
    if (!observations.has(key))
      observations.set(key, []);
    observations.get(key)!.push({
      x: String(row[folded.keyColumn] ?? ''),
      y: Number(row[valueField] ?? 0),
      z: String(row[nameField] ?? ''),
    });
  }
  return [...observations.values()];
}

/**
 * What a scatter's points carry beside their position: the legend each one is
 * listed under, and the measurement its colour or size is drawn from.
 */
interface ScatterExtras {
  /** The field whose value names each point's group in the legend. */
  readonly groupField?: string;
  /** The channel a third measurement is read from. */
  readonly measure?: VegaLiteChannelDef;
}

function extractScatterData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  extras: ScatterExtras = {},
): ScatterPoint[] {
  const xField = encoding.x?.field ?? 'x';
  const yField = encoding.y?.field ?? 'y';
  // What the `text` mark writes at each position, which is the thing that
  // mark is drawn for. Absent on every other mark that reaches here, and an
  // empty string counts as absent per `ScatterPoint.label` (#1124).
  const labelField = hasField(encoding.text) ? encoding.text?.field : undefined;
  const { groupField, measure } = extras;
  const measureField = measure?.field;
  // A column called cluster is the analysis' own answer. Where the colour is
  // already drawn from it, its legend says so and the points need not.
  const readsCluster = groupField !== 'cluster' && measureField !== 'cluster';

  return rows.map((row) => {
    const point: ScatterPoint = {
      x: Number(row[xField] ?? 0),
      y: Number(row[yField] ?? 0),
    };
    // A row with no measurement keeps no `z`: read as 0 it would be heard at
    // one end of the range, as a point that was measured there.
    if (measureField !== undefined) {
      const z = measuredValue(row, measure, measureField);
      if (z !== undefined)
        point.z = z;
    }
    // As the legend writes it, a null or missing value included: Vega-Lite
    // lists those as "null" and "undefined", two groups of their own.
    if (groupField !== undefined)
      point.zGroup = String(row[groupField]);
    const label = labelField === undefined ? undefined : row[labelField];
    if (label !== undefined && label !== null && String(label) !== '')
      point.label = String(label);
    return readsCluster ? { ...point, ...clusterOf(row.cluster) } : point;
  });
}

/**
 * A row's value on a measurement channel, as a finite number.
 *
 * Read off the channel's own column only: `readEncodedValue` falls back to
 * the row's count, which is a measurement of nothing the channel names.
 *
 * @param row - The row
 * @param channel - The channel the measurement is bound to
 * @param field - The channel's field
 * @returns The number, or `undefined` when the row holds none
 */
function measuredValue(
  row: Record<string, unknown>,
  channel: VegaLiteChannelDef | undefined,
  field: string,
): number | undefined {
  const value = row[field] ?? (channel?.aggregate == null ? undefined : row[`${channel.aggregate}_${field}`]);
  // A written number is one too; a date, a boolean or an empty cell is not.
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === ''))
    return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * The channel a scatter's third measurement is drawn from: a quantitative
 * colour, which shades the points along a scale, or else a quantitative size,
 * which is what makes a bubble chart.
 *
 * A point carries one `z`, so where both are bound the colour is read, as it
 * is the one channel the other layer types name their z axis by. Whichever
 * it is, the number is the field's own, never the shade or the area it was
 * drawn as. A binned or dated channel, a count, and a channel set to a
 * constant measure nothing of one point.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The channel, or `undefined` when no measurement is drawn
 */
function measureChannelOf(encoding: VegaLiteEncoding): VegaLiteChannelDef | undefined {
  return [encoding.color, encoding.fill, encoding.size].find(channel =>
    hasField(channel) && channel?.type === 'quantitative' && !channel.bin && channel.timeUnit == null);
}

/** The groups a scatter's legend splits its points into. */
interface ColourGroups {
  /** The field whose value names each point's group. */
  readonly field: string;
  /** What the legend is titled: the channel's title, or the field. */
  readonly label: string;
  /** The groups' names, in the order the legend lists them. */
  readonly levels: string[];
}

/**
 * The groups a scatter's colour, or else its shape, splits its points into,
 * in the order its legend lists them.
 *
 * Vega-Lite draws a scatter coloured by a nominal or ordinal field as one
 * mark, each point in its group's colour, and names the groups in a legend.
 * Read without them, the groups could not be told apart: the iris scatter
 * coloured by species was announced as one cloud of 150 points, no species
 * ever said, and none could be walked on its own. Each point is given its
 * group as `zGroup`, and MAIDR reads the one layer as the whole cloud and as
 * each group in turn, on the layer's own marks.
 *
 * A `shape` bound to such a field has a legend of its own and is read where
 * the colour names no group. Where both do, the colour is read: a point
 * carries one group.
 *
 * The legend lists the groups in the order of the channel's scale domain,
 * which Vega sorts unless the spec orders it; without a compiled view, the
 * groups are listed as their rows first name them. A colour that is
 * continuous shades the points along a scale rather than grouping them
 * (see {@link measureChannelOf}), and a single group is the whole cloud, so
 * neither groups it.
 *
 * @param rows - The scatter's rows, in the order its points are drawn
 * @param encoding - The layer's encoding, merged with any parent's
 * @param legendOrder - Reads a channel's scale domain, when the view has one
 * @returns The groups, or `undefined` when no channel groups the points
 */
function colourGroupsOf(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  legendOrder: (channel: 'color' | 'shape') => unknown[] | undefined,
): ColourGroups | undefined {
  const channels = [['color', encoding.color ?? encoding.fill], ['shape', encoding.shape]] as const;
  for (const [scale, channel] of channels) {
    const field = channel?.field;
    if (!isCategorical(channel) || typeof field !== 'string'
      || channel?.aggregate != null || channel?.bin || channel?.timeUnit != null) {
      continue;
    }
    const names = new Set<string>();
    for (const row of rows)
      names.add(String(row[field]));
    if (names.size < 2)
      continue;
    // The legend's order first, then any group it does not list, as drawn.
    // A group no row of this layer is in is not listed: a legend shared with
    // another panel lists that panel's groups too.
    const legend = (legendOrder(scale) ?? []).map(String);
    const levels = [...legend.filter(name => names.has(name)), ...[...names].filter(name => !legend.includes(name))];
    // `||`, not `??`: an empty title falls back to the field, as
    // `colorFieldLabel` does.
    return { field, label: channel?.title || field, levels: [...new Set(levels)] };
  }
  return undefined;
}

/** The transforms that add a field to every row and keep the rows and their order. */
const FIELD_TRANSFORMS = ['calculate', 'timeUnit', 'bin'] as const;

/**
 * Whether a scatter's inline rows are the points its mark draws, one to one
 * and in order, which is what pairing its n-th point with the n-th mark needs.
 *
 * A transform that drops, adds or reorders rows (a filter, a sample, a sort,
 * an aggregate, a fold) changes what is drawn, and so do an `order` channel,
 * which draws the points sorted, and a missing or non-numeric position, which
 * Vega-Lite leaves undrawn. Read from the spec's rows, the marks would then
 * outline other points than the ones announced, which misleads more than no
 * outline does.
 *
 * @param rows - The layer's rows
 * @param encoding - The layer's encoding
 * @param transform - Every transform that runs before the layer is drawn
 * @returns Whether the rows are drawn as listed
 */
function drawsRowsAsListed(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  transform: VegaLiteTransform[] | undefined,
): boolean {
  if ((transform ?? []).some(step => !FIELD_TRANSFORMS.some(kind => kind in step)))
    return false;
  // `order` is not among the channels the adapter types.
  if ((encoding as Record<string, unknown>).order != null)
    return false;
  const positions = [encoding.x?.field, encoding.y?.field].filter((field): field is string => typeof field === 'string');
  return rows.every(row => positions.every((field) => {
    const value = row[field];
    return value != null && value !== '' && !(typeof value === 'number' && !Number.isFinite(value));
  }));
}

/** The `errorband` layers, which no selector outlines (see `convertLayerSpec`). */
const unoutlinedBands = new WeakSet<MaidrLayer>();

/**
 * Say once for a chart which of its layers are error bands read without an
 * outline: a band is one shape for every sample, and an error bar layer
 * outlines one element per sample.
 *
 * @param subplots - The chart's subplots
 */
function warnUnoutlinedBands(subplots: MaidrSubplot[][]): void {
  const names = subplots.flat().flatMap(subplot => subplot.layers).filter(layer => unoutlinedBands.has(layer)).map(layer => `"${layer.name ?? layer.id}"`);
  if (names.length === 0)
    return;
  console.warn(
    `[maidr/vegalite] The errorband layers ${names.join(', ')} are read without an outline: a band is drawn `
    + 'as one shape for all of its points, and an error bar layer outlines one element per point.',
  );
}

/**
 * The rows an `errorband` draws its band from, with the bounds Vega computed.
 *
 * An `errorband` is a composite mark, a layer of its parts, so its band is
 * drawn a level down (`<unit>_layer_0_marks`), from rows Vega aggregated into
 * `center_<field>`, `lower_<field>` and `upper_<field>`. In a facet's panel
 * the layer has no mark of its own name, and it was read from the panel's
 * share of its raw rows: means with no interval, for any `extent` but the
 * default (#1820).
 *
 * @param mark - The layer's mark type
 * @param encoding - The layer's encoding, merged with any parent's
 * @param view - The compiled view, when one was supplied
 * @param place - Where the layer is drawn
 * @returns The band's rows, or `undefined` when it is not an `errorband` or
 * its band's rows carry no bound
 */
function drawnBandRows(
  mark: string,
  encoding: VegaLiteEncoding,
  view: VegaView | undefined,
  place: UnitPlace,
): Record<string, unknown>[] | undefined {
  if (!view || mark !== 'errorband')
    return undefined;
  const valChannel = isHorizontalEncoding(encoding) ? encoding.x : encoding.y;
  const valField = valChannel?.field;
  if (!valField)
    return undefined;
  const rows = drawnMarkRows(view, compiledName(place.view, 'layer_0'), place);
  return rows && rows.length > 0 && (`lower_${valField}` in rows[0] || `upper_${valField}` in rows[0])
    ? rows
    : undefined;
}

/** Channels that name a field without the layer reading its values. */
const UNREAD_CHANNELS = new Set(['tooltip', 'href', 'url', 'description']);

/**
 * The transforms whose rows are not the rows they are given: a group's
 * summary, a row per value, a fitted curve, an estimate. Without a view the
 * inline rows are read in their place, so a layer drawn after one is read
 * wrong whatever field it reads. Measured on vega-lite 6.5.0, converted
 * without a view: a sum by group read three bars of 0 for two drawn, a fold
 * three bars of "" and 0, a regression the raw points rather than its line,
 * a density 0 everywhere, a flatten its arrays as missing.
 */
const RESHAPING_TRANSFORMS = [
  'aggregate',
  'fold',
  'flatten',
  'regression',
  'loess',
  'density',
  'pivot',
  'impute',
  'quantile',
  'sample',
] as const;

/**
 * The fields a transform that keeps its rows writes: the `as` of a
 * `calculate`, `bin`, `timeUnit`, `stack` or `lookup`, the `as` of each
 * operation of a `window` or `joinaggregate`, or the fields a `lookup`
 * copies.
 *
 * @param step - The transform
 * @returns Its fields
 */
function writtenFields(step: VegaLiteTransform): string[] {
  const as = step.as;
  const named = typeof as === 'string' ? [as] : Array.isArray(as) ? as : [];
  // `bin` writes the bin's end beside its start.
  const binEnd = step.bin !== undefined && typeof as === 'string' ? [`${as}_end`] : [];
  const operations = step.window ?? step.joinaggregate;
  const ops = Array.isArray(operations) ? operations.map(operation => (operation as { as?: unknown })?.as) : [];
  const from = (step as { from?: { fields?: unknown } }).from;
  const copied = step.lookup !== undefined && as === undefined && Array.isArray(from?.fields) ? from.fields : [];
  return [...named, ...binEnd, ...ops, ...copied].filter((field): field is string => typeof field === 'string');
}

/**
 * Why a layer cannot be read without a compiled view: the fields its
 * channels read that a transform above it writes, and the transforms above
 * it that do not keep their rows.
 *
 * Without a view a layer is read from its spec's inline values, on which no
 * transform has run, so a written field is in no row, or holds the value it
 * had before the transform replaced it. Read as numbers, its values were
 * all 0: a bar of `datum.w * 2` read "Double w is 0" over bars drawn at 2
 * and 8 (#1854), and a waterfall over a running `sum` read every step as 0
 * to 0. The bundle has no Vega expression parser to evaluate a calculation
 * with. A `filter` keeps or drops rows and writes no field, so it is not
 * counted here.
 *
 * A `sample` of at least as many rows as the spec holds keeps them all, and
 * is read as main read it.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @param transform - The transforms that made its rows, outermost first
 * @param rowCount - How many rows the spec's inline values hold
 * @returns Each reason, as the warning names it: `"w2"`, or `a "fold"`
 */
function calculatedChannelFields(
  encoding: VegaLiteEncoding,
  transform: readonly VegaLiteTransform[] | undefined,
  rowCount = Number.POSITIVE_INFINITY,
): string[] {
  const steps = transform ?? [];
  const keepsAll = (step: VegaLiteTransform): boolean =>
    typeof step.sample === 'number' && step.sample >= rowCount;
  const reshaping = steps.filter(step => !keepsAll(step))
    .flatMap(step => RESHAPING_TRANSFORMS.filter(kind => kind in step))
    .map(kind => `a "${kind}"`);
  const written = new Set(steps.flatMap(writtenFields));
  const read = Object.entries(encoding)
    .filter(([channel]) => !UNREAD_CHANNELS.has(channel))
    .map(([, def]) => (def as VegaLiteChannelDef | undefined)?.field)
    .filter((field): field is string => typeof field === 'string' && written.has(field))
    .map(field => `"${field}"`);
  return [...new Set([...read, ...reshaping])];
}

/**
 * How many rows a spec's inline values hold.
 *
 * @param spec - The spec
 * @returns The count, or infinity where the spec writes none
 */
function inlineRowCount(spec: VegaLiteSpec): number {
  const values = (spec.data as { values?: unknown } | undefined)?.values;
  return Array.isArray(values) ? values.length : Number.POSITIVE_INFINITY;
}

/**
 * Whether a layer of a layered spec reads a field a transform makes (see
 * {@link calculatedChannelFields}).
 *
 * @param spec - The layer, if there is one
 * @param parent - The layered spec's encoding and transforms
 * @param parent.encoding - Its encoding
 * @param parent.transform - Its transforms
 * @returns True when it does
 */
function readsTransformedField(
  spec: VegaLiteSpec | undefined,
  parent: { encoding?: VegaLiteEncoding; transform?: VegaLiteTransform[] },
): boolean {
  return spec !== undefined && calculatedChannelFields(
    { ...parent.encoding, ...spec.encoding },
    [...(parent.transform ?? []), ...(spec.transform ?? [])],
    inlineRowCount(spec),
  ).length > 0;
}

/**
 * Say once for a chart which transformed fields left their layers out of it.
 */
function warnUncalculatedFields(): void {
  if (uncalculatedFields.size === 0)
    return;
  const fields = [...uncalculatedFields].filter(reason => reason.startsWith('"'));
  const kinds = [...uncalculatedFields].filter(reason => !reason.startsWith('"'));
  const reasons = [
    ...(fields.length > 0 ? [`reading ${fields.join(', ')}`] : []),
    ...(kinds.length > 0 ? [`drawn after ${kinds.join(', ')}`] : []),
  ].join('; ');
  uncalculatedFields.clear();
  console.warn(
    `[maidr/vegalite] The layers that need a transform to run (${reasons}) are left out, or read `
    + 'with no data where no other layer is read: the spec was converted without a view, so no transform '
    + 'runs and the values would be wrong. embed() and bindVegaLite() read them from the drawn chart.',
  );
}

/**
 * Say once for a chart that a filter of its could not be applied.
 */
function warnUnappliedFilters(): void {
  if (unappliedFilters.size === 0)
    return;
  unappliedFilters.clear();
  console.warn(
    '[maidr/vegalite] A layer whose filter is an expression, or tests a field a transform makes, is left out, '
    + 'or read with no data where no other layer is read: the spec was converted without a view, and only a '
    + 'filter on a field (equal, lt, lte, gt, gte, range, oneOf, valid, and not, and, or of them) or '
    + '`datum.field === value` is applied here. embed() and bindVegaLite() read the rows the chart draws.',
  );
}

/** A test of one row: whether a filter keeps it. */
type RowTest = (row: Record<string, unknown>) => boolean;

/**
 * An expression filter in the one form this applies: `datum.f === value`,
 * as Altair writes `alt.datum.f == value`.
 */
const EQUALITY_EXPRESSION
  = /^datum(?:\.([A-Za-z_$][\w$]*)|\[(['"])([^'"]*)\2\])\s*(===?|!==?)\s*(?:'([^']*)'|"([^"]*)"|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false))$/;

/**
 * The test a filter written as an expression puts each row to, when it is
 * a field compared with a literal.
 *
 * @param expression - The filter
 * @param made - The fields transforms above it make
 * @returns The test, or `undefined` for any other expression
 */
function expressionTest(expression: string, made: ReadonlySet<string>): RowTest | undefined {
  const match = EQUALITY_EXPRESSION.exec(stripBalancedOuterParens(expression));
  if (!match)
    return undefined;
  const field = match[1] ?? match[3];
  if (!field || made.has(field))
    return undefined;
  const text = match[5] ?? match[6];
  const literal: unknown = text !== undefined
    ? text
    : match[7] !== undefined ? Number(match[7]) : match[8] === 'true';
  const operator = match[4];
  const loose = operator.length === 2;
  // eslint-disable-next-line eqeqeq -- `==` is the expression's own operator
  const equal = (value: unknown): boolean => (loose ? value == literal : value === literal);
  return operator.startsWith('!') ? row => !equal(row[field]) : row => equal(row[field]);
}

/**
 * The test a filter written as a predicate puts each row to.
 *
 * Applied as Vega-Lite compiles each: `equal` and `oneOf` by strict
 * equality, `lt`, `lte`, `gt`, `gte` and `range` (bounds included, `null`
 * open) by JavaScript's comparison, whatever the row holds, as Vega's
 * expressions compare (a bound must be a number), and `valid` as Vega's
 * `isValid(v) && isFinite(+v)`.
 *
 * @param predicate - The filter
 * @param made - The fields transforms above it make
 * @param parsed - The fields Vega parses before filtering (dates)
 * @returns The test, or `undefined` for a predicate this cannot apply: on
 * a time unit, a date, a selection, or a field a transform makes
 */
function predicateTest(predicate: unknown, made: ReadonlySet<string>, parsed: ReadonlySet<string>): RowTest | undefined {
  if (typeof predicate === 'string')
    return expressionTest(predicate, made);
  if (typeof predicate !== 'object' || predicate === null)
    return undefined;
  const p = predicate as Record<string, unknown>;
  const all = (list: unknown): RowTest[] | undefined => {
    if (!Array.isArray(list))
      return undefined;
    const tests = list.map(one => predicateTest(one, made, parsed));
    return tests.every((test): test is RowTest => test !== undefined) ? tests : undefined;
  };
  if ('not' in p) {
    const test = predicateTest(p.not, made, parsed);
    return test && (row => !test(row));
  }
  if ('and' in p) {
    const tests = all(p.and);
    return tests && (row => tests.every(test => test(row)));
  }
  if ('or' in p) {
    const tests = all(p.or);
    return tests && (row => tests.some(test => test(row)));
  }
  const field = p.field;
  const keys = Object.keys(p).filter(key => key !== 'field');
  if (typeof field !== 'string' || /[.[\]\\]/.test(field) || made.has(field) || parsed.has(field) || keys.length !== 1)
    return undefined;
  const value = (row: Record<string, unknown>): unknown => row[field];
  const bound = p[keys[0]];
  const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  switch (keys[0]) {
    case 'equal':
      return bound !== null && typeof bound === 'object' ? undefined : row => value(row) === bound;
    case 'oneOf':
      return Array.isArray(bound) && bound.every(one => one === null || typeof one !== 'object')
        ? row => bound.includes(value(row))
        : undefined;
    case 'lt':
      return isNumber(bound) ? row => (value(row) as number) < bound : undefined;
    case 'lte':
      return isNumber(bound) ? row => (value(row) as number) <= bound : undefined;
    case 'gt':
      return isNumber(bound) ? row => (value(row) as number) > bound : undefined;
    case 'gte':
      return isNumber(bound) ? row => (value(row) as number) >= bound : undefined;
    case 'range': {
      if (!Array.isArray(bound) || bound.length !== 2 || !bound.every(end => end === null || isNumber(end)))
        return undefined;
      // `inrange` when both ends are given, which takes them in either order.
      const [first, second] = bound as Array<number | null>;
      const [low, high] = first !== null && second !== null && first > second ? [second, first] : [first, second];
      return row => (low === null || (value(row) as number) >= low) && (high === null || (value(row) as number) <= high);
    }
    case 'valid': {
      // `isValid(v) && isFinite(+v)`: not null or undefined, and a finite
      // number once coerced (so not NaN): '' is valid, Infinity is not.
      const valid = (row: Record<string, unknown>): boolean => {
        const v = value(row);
        return v != null && Number.isFinite(Number(v));
      };
      return typeof bound === 'boolean' ? row => valid(row) === bound : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * The test a layer's filters put its inline rows to, for a spec converted
 * without a view, which runs none of them.
 *
 * Called only for a layer that {@link calculatedChannelFields} finds
 * readable, so every transform above it keeps its rows. A filter is
 * applied where it tests a field none of them writes. A field a temporal
 * channel reads is parsed by Vega before it is filtered, so a filter on it
 * is not applied to the text the rows hold.
 *
 * @param transform - The transforms that made the layer's rows, outermost first
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The test, `undefined` when the layer has no filter, or `null`
 * when a filter cannot be applied
 */
function rowFilter(
  transform: readonly VegaLiteTransform[] | undefined,
  encoding: VegaLiteEncoding,
): RowTest | null | undefined {
  const parsed = new Set(Object.values(encoding)
    .filter((def): def is VegaLiteChannelDef => typeof def === 'object' && def !== null
      && ((def as VegaLiteChannelDef).type === 'temporal' || (def as VegaLiteChannelDef).timeUnit != null))
    .map(def => def.field)
    .filter((field): field is string => typeof field === 'string'));
  const made = new Set<string>();
  const tests: RowTest[] = [];
  for (const step of transform ?? []) {
    if (step.filter !== undefined) {
      const test = predicateTest(step.filter, made, parsed);
      if (!test)
        return null;
      tests.push(test);
      continue;
    }
    for (const field of writtenFields(step))
      made.add(field);
  }
  return tests.length === 0 ? undefined : row => tests.every(test => test(row));
}

/** The grouped scatters, converted without a view, that no selector outlines. */
const unplacedColourGroups = new WeakSet<MaidrLayer>();

/**
 * Say once for a chart which of its grouped scatters, converted without a
 * view, are read without an outline (see `drawsRowsAsListed`).
 *
 * @param subplots - The chart's subplots
 */
function warnUnplacedColourGroups(subplots: MaidrSubplot[][]): void {
  const names = subplots.flat().flatMap(subplot => subplot.layers).filter(layer => unplacedColourGroups.has(layer)).map(layer => `"${layer.name ?? layer.id}"`);
  if (names.length === 0)
    return;
  console.warn(
    `[maidr/vegalite] The grouped scatter layers ${names.join(', ')} were converted without a view and are `
    + 'read without an outline. Without a view a group\'s points are outlined only when the spec\'s rows are '
    + 'the points it draws, in order (no transform that drops, adds or reorders rows, no `order` channel, no '
    + 'missing position). embed() and bindVegaLite() outline them.',
  );
}

/**
 * The observations of a rug, one position each, off whichever channel the
 * ticks stand on.
 *
 * A rug's marks are on one axis; the other channel is not bound to a field,
 * so there is nothing to read there and the point carries the one
 * coordinate the chart draws. Coerced with `Number()` as the scatter's are:
 * a rug is only ever drawn on a quantitative axis, and a name here would be
 * a strip plot, which resolves to a dot plot before this runs.
 *
 * @param rows - The layer's rows
 * @param encoding - The layer's encoding
 * @param onY - Whether the ticks stand on the y axis
 * @returns One point per row
 */
function extractRugData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  onY: boolean,
): RugPoint[] {
  const field = (onY ? encoding.y?.field : encoding.x?.field) ?? (onY ? 'y' : 'x');
  return rows.map(row => (onY ? { y: Number(row[field] ?? 0) } : { x: Number(row[field] ?? 0) }));
}

/**
 * The categories of one heatmap axis, in the order the chart draws them.
 *
 * Vega sorts a nominal domain rather than keeping the rows' own order, so the
 * two disagree whenever the data was not listed already sorted — and a chart
 * announced in the rows' order then describes a grid nobody is looking at.
 *
 * Nothing is reversed. Vega lays a band scale's first domain value out at the
 * top*, which is the order {@link HeatmapData} asks for; the sibling
 * adapters reverse only because their libraries count from the bottom (#977).
 *
 * The order can come only from the compiled view: `sort` on the encoding may
 * name another field, invert it, or give an explicit list, and only Vega
 * knows what those resolved to. Without a view the rows' own order is the
 * best guess available, and is what this returns.
 *
 * @param view - The compiled view, when one was supplied
 * @param channel - The positional channel, `'x'` or `'y'`
 * @param scopes - The compiled names of the views whose scales the layer can
 * read, its own first
 * @param seen - The categories the rows carried, in the order they arrived
 * @returns The drawn order, or `seen` when there is no view to ask
 */
function orderedHeatmapAxis(
  view: VegaView | undefined,
  channel: string,
  scopes: readonly string[],
  seen: string[],
): string[] {
  const domain = readScaleDomain(view, channel, scopes);
  if (!domain)
    return seen;

  const present = new Set(seen);
  const ordered = domain.map(String).filter(value => present.has(value));
  // A domain naming *more* than this layer draws is still authoritative about
  // the relative order of what it does draw — a scale shared across a
  // composite spec is the ordinary case — so the extras are simply filtered
  // out. A domain missing one of the rows is a different matter: it is not
  // describing this grid, and taking it would drop a row the chart shows.
  return ordered.length === seen.length ? ordered : seen;
}

/** One axis of a heatmap: its labels in drawn order, and each row's label. */
interface HeatmapAxis {
  labels: string[];
  labelOf: (row: Record<string, unknown>) => string;
}

/**
 * The name of one bin, in the words the histogram layer reads a bin in.
 *
 * @param start - The bin's lower edge
 * @param end - The bin's upper edge
 * @returns The bin's name, "4 through 6"
 */
function binName(start: number, end: number): string {
  return `${withoutFloatNoise(start)} through ${withoutFloatNoise(end)}`;
}

/**
 * The bins of a binned heatmap axis, in the order the chart draws them.
 *
 * A binned field is drawn on a continuous scale, whose domain is the extent
 * of the bins rather than a list of them, so {@link orderedHeatmapAxis} has
 * nothing to match the labels against. Each bin is placed instead where the
 * compiled scale draws its lower edge: left to right on x, and top to bottom
 * on y, which runs the highest bin first unless the scale is reversed.
 * Without a scale the bins are put in Vega-Lite's default order.
 *
 * @param view - The compiled view, when one was supplied
 * @param channel - The positional channel, `'x'` or `'y'`
 * @param scopes - The compiled names of the views whose scales the layer can
 * read, its own first
 * @param starts - Each bin's name and its lower edge
 * @returns The bins' names in drawn order
 */
function orderedBins(
  view: VegaView | undefined,
  channel: 'x' | 'y',
  scopes: readonly string[],
  starts: Map<string, number>,
): string[] {
  // A compiled scale is also a function from a value to where it is drawn.
  // Without one every position is NaN, and the bins take the default order.
  const scale: unknown = readScale(view, channel, scopes);
  const drawnAt = typeof scale === 'function' ? scale as (value: number) => unknown : undefined;
  const bins = [...starts].map(([name, start]) => ({ name, start, at: Number(drawnAt?.(start)) }));
  if (bins.every(bin => Number.isFinite(bin.at)))
    return bins.sort((a, b) => a.at - b.at).map(bin => bin.name);
  bins.sort((a, b) => a.start - b.start);
  return (channel === 'y' ? bins.reverse() : bins).map(bin => bin.name);
}

/** The most bins {@link withEmptyHeatmapBins} spreads an axis over. */
const MAX_HEATMAP_BINS = 1000;

/**
 * A binned heatmap axis' bins, with the bins between the first and the last
 * that no row names put back.
 *
 * Vega-Lite aggregates a heatmap's rows, so a bin no value falls in has no
 * row in any column, and an axis built from the rows' bins skips it: Up from
 * "6 through 8" read "10 through 12", and nothing said that the band from 8
 * to 10 was drawn empty (#1814). The histogram layer fills the same gaps
 * (`withEmptyBins` in `vegalite-entry.ts`).
 *
 * Every bin is one step wide, so the bins are the first bin's start plus a
 * whole number of steps. Nothing is added when the bins do not share one
 * width, when a bin does not start a whole number of steps from the first,
 * or when the axis would hold more than {@link MAX_HEATMAP_BINS} bins.
 *
 * @param starts - Each bin's name and its lower edge
 * @param widths - The widths of the rows' bins
 * @returns The bins with the empty ones added, or `starts` itself
 */
function withEmptyHeatmapBins(
  starts: Map<string, number>,
  widths: readonly number[],
): Map<string, number> {
  if (starts.size < 2)
    return starts;
  const step = widths[0];
  const slack = Math.abs(step) * 1e-6;
  if (!(step > 0) || widths.some(width => Math.abs(width - step) > slack))
    return starts;

  const edges = [...starts.values()];
  const first = Math.min(...edges);
  const count = Math.round((Math.max(...edges) - first) / step) + 1;
  const stepsFromFirst = (value: number): number => (value - first) / step;
  if (count > MAX_HEATMAP_BINS
    || edges.some(value => Math.abs(stepsFromFirst(value) - Math.round(stepsFromFirst(value))) > 1e-6)) {
    return starts;
  }

  const taken = new Set(edges.map(value => Math.round(stepsFromFirst(value))));
  const filled = new Map(starts);
  for (let k = 0; k < count; k++) {
    if (!taken.has(k)) {
      const low = first + k * step;
      filled.set(binName(low, low + step), low);
    }
  }
  return filled;
}

/**
 * One heatmap axis: the labels its rows carry, in drawn order.
 *
 * A binned channel's rows carry no value under its field, only the bin's
 * edges under the columns Vega-Lite compiles them to, so each bin is named by
 * its edges. Read by the field, every row of such a chart was one label, the
 * empty one (#1749).
 *
 * @param rows - The layer's rows
 * @param channel - The positional channel's definition
 * @param axis - Which channel, `'x'` or `'y'`
 * @param view - The compiled view, when one was supplied
 * @param scopes - The compiled names of the views whose scales the layer can
 * read, its own first
 * @returns The axis' labels and how a row is labelled
 */
function heatmapAxis(
  rows: Record<string, unknown>[],
  channel: VegaLiteChannelDef | undefined,
  axis: 'x' | 'y',
  view: VegaView | undefined,
  scopes: readonly string[],
): HeatmapAxis {
  const field = channel?.field ?? axis;
  const binned = channel?.bin != null && channel.bin !== false;
  const { start, end } = binned ? binColumns(rows, field) : {};
  if (start !== undefined && end !== undefined) {
    // A null edge is not a bin: `Number(null)` would name it "0 through 0".
    // Its row is labelled with nothing and so is left off the grid.
    const edge = (value: unknown): number =>
      (value === null || value === undefined || value === '' ? Number.NaN : Number(value));
    const labelOf = (row: Record<string, unknown>): string => {
      const low = edge(row[start]);
      const high = edge(row[end]);
      return Number.isFinite(low) && Number.isFinite(high) ? binName(low, high) : '';
    };
    const starts = new Map<string, number>();
    const widths: number[] = [];
    for (const row of rows) {
      const label = labelOf(row);
      if (label !== '') {
        starts.set(label, edge(row[start]));
        widths.push(edge(row[end]) - edge(row[start]));
      }
    }
    return { labels: orderedBins(view, axis, scopes, withEmptyHeatmapBins(starts, widths)), labelOf };
  }

  const labelOf = (row: Record<string, unknown>): string => String(row[field] ?? '');
  const seen = [...new Set(rows.map(labelOf))];
  return { labels: orderedHeatmapAxis(view, axis, scopes, seen), labelOf };
}

function extractHeatmapData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  view: VegaView | undefined,
  scopes: readonly string[],
): HeatmapData {
  const shade = encoding.color ?? encoding.fill;
  const colorField = shade?.field ?? 'value';

  const xAxis = heatmapAxis(rows, encoding.x, 'x', view, scopes);
  const yAxis = heatmapAxis(rows, encoding.y, 'y', view, scopes);
  const xLabels = xAxis.labels;
  const yLabels = yAxis.labels;

  const xIndex = new Map(xLabels.map((l, i) => [l, i]));
  const yIndex = new Map(yLabels.map((l, i) => [l, i]));
  // Absent rather than zero: the labels are the union of what the rows
  // mention, so any (x, y) pair the data skips is a hole in the rectangle, and
  // a hole filled with a zero is a value the chart never drew (#1191).
  const points: (number | null)[][] = yLabels.map(() => xLabels.map(() => null));

  for (const row of rows) {
    const xi = xIndex.get(xAxis.labelOf(row));
    const yi = yIndex.get(yAxis.labelOf(row));
    if (xi !== undefined && yi !== undefined) {
      // An aggregated colour is under the column Vega-Lite compiles it to
      // (`mean_temp`, or `__count`), not under its field: read by the field,
      // every cell of a grid of means or of counts was announced as missing.
      // Only a count falls back to the row's own: a mean whose column the
      // rows lack is a missing cell, not the number of rows behind it.
      const value = shade?.aggregate === 'count'
        ? readEncodedValue(row, shade, colorField)
        : row[colorField] ?? (shade?.aggregate == null ? undefined : row[`${shade.aggregate}_${colorField}`]);
      points[yi][xi] = value === null || value === undefined ? null : Number(value);
    }
  }

  return { x: xLabels, y: yLabels, points };
}

/**
 * Extract box plot data, preferring pre-computed Vega statistics when
 * available.  Vega-Lite's `boxplot` mark compiles to datasets with
 * `lower_box_<field>`, `upper_box_<field>`, `mid_box_<field>`,
 * `lower_whisker_<field>`, and `upper_whisker_<field>` columns.
 * When a table carries all five we use them directly; otherwise we compute
 * the statistics from the raw values.
 *
 * Only the `min-max` extent puts all five on one table. For the default
 * (Tukey) extent the median and the whisker ends are in tables of their own,
 * and the one a layer's rows usually resolve to when its data is named -- as
 * Altair names it -- is the joinaggregate stage: every raw row plus
 * `lower_box_*` and `upper_box_*` alone. Read as computed, that announced
 * every median as 0, the quartiles as the whisker ends, and every value
 * outside the box as an outlier; read for its raw values, it gives the
 * statistics the chart draws.
 */
function extractBoxData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): BoxPoint[] {
  // Mirror the valField pattern: catField is the NON-quantitative field so
  // horizontal boxplots (x=quant, y=nominal) group by y, not x. Without
  // this, horizontal Iris boxplots group by 43 unique petalLength values
  // instead of 3 species, which causes BOX BUILD count-mismatch SKIP.
  const catField = encoding.x?.type === 'quantitative'
    ? (encoding.y?.field ?? 'y')
    : (encoding.x?.field ?? 'x');
  const valField = encoding.x?.type === 'quantitative'
    ? (encoding.x?.field ?? 'x')
    : (encoding.y?.field ?? 'y');

  // Detect pre-computed Vega statistics.
  const lowerBoxKey = `lower_box_${valField}`;
  const upperBoxKey = `upper_box_${valField}`;
  const midBoxKey = `mid_box_${valField}`;
  const lowerWhiskerKey = `lower_whisker_${valField}`;
  const upperWhiskerKey = `upper_whisker_${valField}`;

  const hasPrecomputed = rows.length > 0
    && [lowerBoxKey, upperBoxKey, midBoxKey, lowerWhiskerKey, upperWhiskerKey]
      .every(key => key in rows[0]);

  // Boxes are emitted in the same order as the rows of the compiled
  // dataset. We keep that order so highlight indices match the SVG
  // group order.
  if (hasPrecomputed) {
    // One row per box (the min-max extent's table), or a denormalized
    // dataset repeating a box's statistics on every one of its raw rows.
    // Deduplicate by category, and take the raw values that fall outside
    // the whisker bounds as outliers when the rows carry them.
    interface BoxAccumulator {
      stats: { min: number; q1: number; q2: number; q3: number; max: number };
      lowerOutliers: number[];
      upperOutliers: number[];
    }
    const groups = new Map<string, BoxAccumulator>();

    for (const row of rows) {
      const fill = String(row[catField] ?? '');

      // Pre-computed stats (identical for every row in this category).
      const min = Number(row[lowerWhiskerKey] ?? row[lowerBoxKey] ?? 0);
      const q1 = Number(row[lowerBoxKey] ?? 0);
      const q2 = Number(row[midBoxKey] ?? 0);
      const q3 = Number(row[upperBoxKey] ?? 0);
      const max = Number(row[upperWhiskerKey] ?? row[upperBoxKey] ?? 0);

      if (!groups.has(fill)) {
        groups.set(fill, {
          stats: { min, q1, q2, q3, max },
          lowerOutliers: [],
          upperOutliers: [],
        });
      }

      // Outlier classification: the raw quantitative value coexists with
      // the aggregated stats in the denormalized dataset. If the field is
      // absent (genuinely pre-aggregated dataset with no raw rows),
      // outliers stay empty — that is the correct behaviour because such
      // datasets do not carry individual outlier observations.
      const rawValue = row[valField];
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
        const g = groups.get(fill)!;
        if (rawValue < g.stats.min) {
          g.lowerOutliers.push(rawValue);
        } else if (rawValue > g.stats.max) {
          g.upperOutliers.push(rawValue);
        }
      }
    }

    // Preserve first-seen category order. Sort outliers ascending per
    // BoxPoint consumer contract.
    const result: BoxPoint[] = [];
    for (const [fill, g] of groups) {
      g.lowerOutliers.sort((a, b) => a - b);
      g.upperOutliers.sort((a, b) => a - b);
      result.push({
        z: fill,
        lowerOutliers: g.lowerOutliers,
        min: g.stats.min,
        q1: g.stats.q1,
        q2: g.stats.q2,
        q3: g.stats.q3,
        max: g.stats.max,
        upperOutliers: g.upperOutliers,
      });
    }
    return result;
  }

  // Fall back to computing from raw values. A table holding neither every
  // statistic nor the raw values -- one of the partial stages, such as the
  // whisker table -- leaves nothing to compute from: every box would be
  // announced as zeros, so say so rather than let it pass unnoticed.
  if (rows.length > 0 && !rows.some(row => isRawValue(row[valField]))) {
    console.warn(
      `[maidr/vegalite] The box plot's rows carry neither every statistic of "${valField}" `
      + 'nor its raw values, so its boxes cannot be read from them.',
    );
  }
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const key = String(row[catField] ?? '');
    const val = Number(row[valField] ?? 0);
    if (!groups.has(key))
      groups.set(key, []);
    groups.get(key)!.push(val);
  }

  const result: BoxPoint[] = [];
  for (const [fill, values] of groups) {
    values.sort((a, b) => a - b);
    const n = values.length;
    const q1 = percentile(values, 0.25);
    const q2 = percentile(values, 0.5);
    const q3 = percentile(values, 0.75);
    const iqr = q3 - q1;
    const lowerFence = q1 - 1.5 * iqr;
    const upperFence = q3 + 1.5 * iqr;

    const lowerOutliers = values.filter(v => v < lowerFence);
    const upperOutliers = values.filter(v => v > upperFence);
    const nonOutliers = values.filter(v => v >= lowerFence && v <= upperFence);

    result.push({
      z: fill,
      lowerOutliers,
      min: nonOutliers.length > 0 ? nonOutliers[0] : (n > 0 ? values[0] : 0),
      q1,
      q2,
      q3,
      max: nonOutliers.length > 0 ? nonOutliers[nonOutliers.length - 1] : (n > 0 ? values[n - 1] : 0),
      upperOutliers,
    });
  }

  return result;
}

/**
 * Whether a cell holds a raw observation a box plot can be computed from.
 * @param value - The cell
 * @returns `true` for a finite number, or text that reads as one
 */
function isRawValue(value: unknown): boolean {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== ''))
    && Number.isFinite(Number(value));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0)
    return 0;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  if (lo === hi)
    return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/**
 * True when the value axis is x — a chart whose rows run across the page
 * rather than up it.
 *
 * The same test `extractBarData`, `extractBoxData` and the layer conversion
 * below already make: a quantitative (or aggregated) x against a category y.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns True when x measures and y names
 */
function isHorizontalEncoding(encoding: VegaLiteEncoding): boolean {
  const xIsQuantitative = encoding.x?.type === 'quantitative'
    || encoding.x?.aggregate != null;
  const yIsQuantitative = encoding.y?.type === 'quantitative'
    || encoding.y?.aggregate != null;
  return xIsQuantitative && !yIsQuantitative;
}

/**
 * Strips binary floating-point noise from a subtracted magnitude.
 *
 * A contribution is derived rather than authored, so `4000.2 - 1707.1`
 * announces as `2293.099999999999` unless it is cleaned up. Twelve
 * significant figures rather than a fixed number of decimals, for the
 * reason `WaterfallTrace` and `GanttTrace` both give: the decimals a chart
 * needs depend on its scale.
 *
 * @param value - A magnitude obtained by subtraction
 * @returns The same magnitude without the trailing artifact
 */
function withoutFloatNoise(value: number): number {
  return Number(value.toPrecision(12));
}

/**
 * The spread Vega-Lite draws by default around an `errorbar` centre.
 *
 * Only the default is reproduced. A spec asking for `ci`, `iqr` or `stdev`
 * gets no bounds from the fallback below rather than a standard error
 * dressed up as the interval it asked for — a wrong interval is worse than
 * an absent one, because the reader has no way to tell.
 *
 * @param values - The observations in one group
 * @returns The standard error, or `NaN` when a single observation makes it
 * undefined
 */
function standardError(values: number[]): number {
  if (values.length < 2)
    return Number.NaN;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0)
    / (values.length - 1);
  return Math.sqrt(variance) / Math.sqrt(values.length);
}

/**
 * Extract error bar data, preferring the bounds Vega-Lite computed.
 *
 * The `errorbar` and `errorband` marks are composites: Vega-Lite aggregates
 * the raw observations itself and compiles the result into
 * `center_<field>`, `lower_<field>` and `upper_<field>` columns, one row per
 * sample. Those columns are the bounds the chart actually drew — whichever
 * `extent` the spec asked for — so they are used verbatim when present, the
 * way {@link extractBoxData} uses `lower_box_<field>`.
 *
 * The fallback runs only when the layer resolved to raw observations, which
 * happens when no compiled view is available. It reproduces Vega-Lite's
 * default extent and nothing else; see {@link standardError}.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @param extent - The spec's declared `extent`, when it declares one
 * @returns One estimate per sample, with the interval when it is known
 */
function extractErrorBarData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  extent?: string,
): ErrorBarPoint[] {
  // The category names the sample and the estimate is always `y`, whichever
  // way round the chart is drawn: `ErrorBarTrace` reads the magnitude off
  // `y` in both orientations and swaps only the axis labels. That is the
  // opposite of `extractBarData`, which moves the value onto `x`.
  const isHorizontal = isHorizontalEncoding(encoding);
  const catChannel = isHorizontal ? encoding.y : encoding.x;
  const valChannel = isHorizontal ? encoding.x : encoding.y;
  const catField = catChannel?.field ?? (isHorizontal ? 'y' : 'x');
  const valField = valChannel?.field ?? (isHorizontal ? 'x' : 'y');

  const lowerKey = `lower_${valField}`;
  const upperKey = `upper_${valField}`;
  const centerKey = `center_${valField}`;

  if (rows.length > 0 && lowerKey in rows[0]) {
    return rows.map((row) => {
      const point: ErrorBarPoint = {
        x: String(row[catField] ?? ''),
        y: Number(row[centerKey] ?? readEncodedValue(row, valChannel, valField) ?? 0),
      };
      // Each bound independently: Vega-Lite draws one-sided intervals, and
      // dropping the estimate for want of the other half loses more than it
      // protects.
      const lower = Number(row[lowerKey]);
      if (Number.isFinite(lower))
        point.yMin = lower;
      const upper = Number(row[upperKey]);
      if (Number.isFinite(upper))
        point.yMax = upper;
      return point;
    });
  }

  // Raw observations: aggregate them the way the mark would have.
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const key = String(row[catField] ?? '');
    const value = Number(row[valField]);
    if (!groups.has(key))
      groups.set(key, []);
    if (Number.isFinite(value))
      groups.get(key)!.push(value);
  }

  const points: ErrorBarPoint[] = [];
  for (const [key, values] of groups) {
    const mean = values.length > 0
      ? values.reduce((sum, value) => sum + value, 0) / values.length
      : 0;
    const point: ErrorBarPoint = { x: key, y: withoutFloatNoise(mean) };
    const spread = extent === undefined || extent === 'stderr'
      ? standardError(values)
      : Number.NaN;
    if (Number.isFinite(spread)) {
      point.yMin = withoutFloatNoise(mean - spread);
      point.yMax = withoutFloatNoise(mean + spread);
    }
    points.push(point);
  }
  return points;
}

/**
 * Which fields a ranged bar reads, and which way round it is drawn.
 *
 * A gantt spans `x`–`x2` with its lanes on y (the ordinary way to draw a
 * schedule); a waterfall, and a vertical ranged bar, span `y`–`y2` with the
 * rows on x.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The row field, the two bound fields, and the orientation
 */
function resolveRangedFields(encoding: VegaLiteEncoding): {
  rowField: string;
  startField: string;
  endField: string;
  isHorizontal: boolean;
} {
  const isHorizontal = hasField(encoding.x) && hasField(encoding.x2);
  return isHorizontal
    ? {
        rowField: encoding.y?.field ?? 'y',
        startField: encoding.x?.field ?? 'x',
        endField: encoding.x2?.field ?? 'x2',
        isHorizontal,
      }
    : {
        rowField: encoding.x?.field ?? 'x',
        startField: encoding.y?.field ?? 'y',
        endField: encoding.y2?.field ?? 'y2',
        isHorizontal,
      };
}

/**
 * Group a ranged bar's rows into lanes.
 *
 * Lanes keep first-seen row order rather than the scale's, so lane k holds
 * the intervals Vega drew k-th — which is what lets the highlight
 * selectors, resolved in DOM order, be sliced per lane. Lanes the scale
 * declares but no row fills are appended after, because an empty lane is a
 * real statement about a schedule and the nested payload exists to carry
 * one.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @param laneDomain - The lane scale's domain, when the view exposes one
 * @returns The lanes and their names, in drawing order
 */
function extractGanttData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  laneDomain?: unknown[],
): GanttData {
  const { rowField, startField, endField } = resolveRangedFields(encoding);

  const lanes = new Map<string, GanttPoint[]>();
  for (const row of rows) {
    const lane = String(row[rowField] ?? '');
    const point: GanttPoint = {
      x: lane,
      start: Number(row[startField] ?? 0),
      end: Number(row[endField] ?? 0),
    };
    if (!lanes.has(lane))
      lanes.set(lane, []);
    lanes.get(lane)!.push(point);
  }

  for (const lane of laneDomain ?? []) {
    const name = String(lane ?? '');
    if (!lanes.has(name))
      lanes.set(name, []);
  }

  return { points: [...lanes.values()], lanes: [...lanes.keys()] };
}

/**
 * Whether grouping the rows into lanes preserves their order.
 *
 * `GanttTrace` slices one flat list of SVG elements into lanes, taking the
 * first lane's worth, then the second's. Vega emits those elements in row
 * order, so the slicing is only correct when each lane's rows are already
 * adjacent. Interleaved rows — a resource booked, then another, then the
 * first again — would hand lane A the element Vega drew for lane B, so the
 * caller withholds the selectors instead.
 *
 * @param rows - The layer's resolved rows
 * @param rowField - The field naming the lane
 * @returns True when every lane's rows are contiguous
 */
function lanesFollowRowOrder(
  rows: Record<string, unknown>[],
  rowField: string,
): boolean {
  const seen = new Set<string>();
  let current: string | undefined;
  for (const row of rows) {
    const lane = String(row[rowField] ?? '');
    if (lane === current)
      continue;
    if (seen.has(lane))
      return false;
    seen.add(lane);
    current = lane;
  }
  return true;
}

/**
 * Read one step per row: where the running total stood before it, where it
 * stood after, and the contribution between them.
 *
 * `start` and `end` come straight from the two positional bounds the bar is
 * drawn between, which are the running totals Vega-Lite's `window` sum
 * produced. `delta` is their difference — carried rather than left to the
 * consumer, per {@link WaterfallPoint}.
 *
 * A step is a `total` when it stands on the baseline at either end of the
 * sequence, which is how the opening and closing bars of a waterfall are
 * drawn: they restate the running total rather than contributing to it. A
 * middle step that happens to start from zero is a contribution like any
 * other, and reads as one.
 *
 * @param rows - The layer's resolved rows
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The steps, in the order the chart draws them
 */
function extractWaterfallData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
): WaterfallPoint[] {
  const { rowField, startField, endField } = resolveRangedFields(encoding);

  return rows.map((row, index) => {
    const start = Number(row[startField] ?? 0);
    const end = Number(row[endField] ?? 0);
    const delta = withoutFloatNoise(end - start);
    const isEndOfSequence = index === 0 || index === rows.length - 1;
    const kind: WaterfallKind = start === 0 && isEndOfSequence
      ? 'total'
      : (delta < 0 ? 'decrease' : 'increase');

    return { x: String(row[rowField] ?? ''), start, end, delta, kind };
  });
}

// ---------------------------------------------------------------------------
// Paired layers — one chart drawn as a segment layer plus a dot layer
// ---------------------------------------------------------------------------

/** Marks Vega-Lite draws a connecting segment with. */
function isConnectorMark(mark: string | null): boolean {
  return mark === 'rule' || mark === 'line';
}

/** Marks Vega-Lite draws a dot with. */
function isDotMark(mark: string | null): boolean {
  return mark === 'point' || mark === 'circle' || mark === 'square';
}

/**
 * The category channel of an encoding and the value channel opposite it.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The two fields and which way round they are drawn, or `null`
 * when the encoding is not one category against one magnitude
 */
function resolveCategoryChannels(encoding: VegaLiteEncoding): {
  catField: string;
  valChannel: VegaLiteChannelDef | undefined;
  valField: string;
  isHorizontal: boolean;
} | null {
  if (!hasField(encoding.x) || !hasField(encoding.y))
    return null;
  const categoricalX = isCategorical(encoding.x);
  const categoricalY = isCategorical(encoding.y);
  if (categoricalX === categoricalY)
    return null;
  return categoricalY
    ? {
        catField: encoding.y?.field ?? 'y',
        valChannel: encoding.x,
        valField: encoding.x?.field ?? 'x',
        isHorizontal: true,
      }
    : {
        catField: encoding.x?.field ?? 'x',
        valChannel: encoding.y,
        valField: encoding.y?.field ?? 'y',
        isHorizontal: false,
      };
}

/**
 * Pair up the two values a dumbbell compares at each category.
 *
 * The two ends are two rows of the same dataset told apart by a grouping
 * field — the year, the treatment arm — which is also where their names
 * come from, and there is no other source for those: announced as "start"
 * and "end", a chart of life expectancy in 1990 against 2020 tells the
 * reader which dot they are on but not which year it is.
 *
 * Returns `null` unless the data really is paired: exactly two values of
 * the grouping field, and exactly one row per category for each of them.
 * A category with three rows, or with the same end twice, is some other
 * chart, and a dumbbell reading of it would silently drop rows.
 *
 * @param rows - The dot layer's resolved rows
 * @param encoding - The dot layer's encoding, merged with any parent's
 * @param endOrder - The colour scale's domain, when the view exposes one
 * @returns The paired rows with their end names, or `null`
 */
function extractDumbbellData(
  rows: Record<string, unknown>[],
  encoding: VegaLiteEncoding,
  endOrder?: unknown[],
): DumbbellData | null {
  const channels = resolveCategoryChannels(encoding);
  const groupField = encoding.color?.field ?? encoding.fill?.field;
  if (!channels || !groupField || rows.length === 0)
    return null;

  // The scale's domain is the order the chart draws the ends in; failing
  // that, the order they first appear in the data. A third distinct value
  // settles it — the group is not a pair — so stop there rather than walk
  // the rest of the rows.
  const ends: string[] = [];
  const endSet = new Set<string>();
  for (const value of endOrder ?? rows.map(row => row[groupField])) {
    const name = String(value ?? '');
    if (endSet.has(name))
      continue;
    if (ends.length === 2)
      return null;
    endSet.add(name);
    ends.push(name);
  }
  if (ends.length !== 2)
    return null;

  const pairs = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const category = String(row[channels.catField] ?? '');
    const end = String(row[groupField] ?? '');
    if (!endSet.has(end))
      return null;
    if (!pairs.has(category))
      pairs.set(category, new Map());
    const pair = pairs.get(category)!;
    if (pair.has(end))
      return null;
    pair.set(end, Number(readEncodedValue(row, channels.valChannel, channels.valField) ?? 0));
  }

  const points: DumbbellPoint[] = [];
  for (const [category, pair] of pairs) {
    const start = pair.get(ends[0]);
    const end = pair.get(ends[1]);
    if (start === undefined || end === undefined)
      return null;
    points.push({ x: category, start, end });
  }

  return { points, startLabel: ends[0], endLabel: ends[1] };
}

// ---------------------------------------------------------------------------
// Choropleth
// ---------------------------------------------------------------------------

/**
 * Where a `geoshape` layer's two facts live: what each region is called,
 * and the value it is shaded by.
 *
 * The region field is the part a map does not carry positionally — a
 * choropleth has no `x` — so it is recovered from the join that built the
 * layer, or named outright in a `usermeta.maidr` block.
 */
interface ChoroplethFields {
  /** Field naming each region, resolved against the row. */
  region: string;
  /** What to call the regions on the announced axis. */
  regionLabel: string;
  /** Field carrying the shaded value. */
  value: string;
  /** What to call the values on the announced axis. */
  valueLabel: string;
  /**
   * The channel `value` came from, when it came from the encoding rather
   * than from a declaration — which is what says whether Vega-Lite renamed
   * the column while aggregating it.
   */
  valueChannel?: VegaLiteChannelDef;
  /** The declaration, when the spec carried one. */
  declaration?: ChoroplethDeclaration;
}

/**
 * Read a field off a row, reaching into nested objects for a dotted name.
 *
 * TopoJSON features nest everything a spec can key on: a world map joins on
 * `properties.name` and a US one on `id`, and Vega resolves both as field
 * accessors. A flat property wins, since Vega-Lite escapes a literal dot in
 * a column name and the unescaped form is then the nested one.
 *
 * @param row - The row the layer resolved
 * @param field - The field name, possibly a dotted path
 * @returns The value, or `undefined` when the path leads nowhere
 */
function readFieldPath(row: Record<string, unknown>, field: string): unknown {
  if (field in row)
    return row[field];
  if (!field.includes('.'))
    return undefined;

  let value: unknown = row;
  for (const step of field.split('.')) {
    if (typeof value !== 'object' || value === null)
      return undefined;
    value = (value as Record<string, unknown>)[step];
  }
  return value;
}

/**
 * A number in degrees, or nothing.
 *
 * Degrees are the whole point of a centroid — they are what settles whether
 * a rising value means north or south — so anything that is not one is left
 * out rather than passed on. A projected or normalised coordinate would put
 * regions in compass directions from one another that the map does not.
 *
 * @param value - Whatever the centroid field resolved to
 * @returns The coordinate, or `undefined`
 */
function toDegrees(value: unknown): number | undefined {
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '')
    return undefined;
  const degrees = Number(value);
  return Number.isFinite(degrees) ? degrees : undefined;
}

/**
 * The field a `geoshape` layer names its regions with, read off the spec.
 *
 * A choropleth is built by joining values onto geometry, and the join key
 * is* the region's identity — it is the one field guaranteed present on
 * every drawn feature and distinct between them. Failing that, the tooltip:
 * on a map it is the only place left where a spec says what a region is,
 * since there is no positional channel to say it. A tooltip entry naming
 * the shaded value is skipped, because announcing the value as the region's
 * name would leave the map with no names at all.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @param transform - The transforms in scope for the layer
 * @param valueField - The field the regions are shaded by
 * @returns The field and the label to announce it under, or `null`
 */
function resolveRegionSource(
  encoding: VegaLiteEncoding,
  transform: VegaLiteTransform[] | undefined,
  valueField: string | undefined,
): { field: string; label: string } | null {
  const joined = transform?.find(entry => typeof entry.lookup === 'string')?.lookup;
  if (typeof joined === 'string' && joined.length > 0) {
    // `properties.name` is a path into the feature, not a name a reader
    // would recognise; the leaf of it is.
    const leaf = joined.slice(joined.lastIndexOf('.') + 1);
    return { field: joined, label: leaf };
  }

  const tooltip = encoding.tooltip;
  const channels = Array.isArray(tooltip) ? tooltip : tooltip ? [tooltip] : [];
  const named = channels.find(
    channel => hasField(channel) && channel.field !== valueField,
  );
  return named?.field ? { field: named.field, label: getAxisLabel(named) } : null;
}

/**
 * Work out which columns a choropleth layer reads.
 *
 * A declaration outranks the spec for both facts. Note that `region` does
 * **not** fall back to a column literally called `region` the way the
 * naming law's other fields fall back to their own names: a `geoshape`
 * spec's join already names the field, so the spec-derived answer is the
 * better default and is used wherever the author named nothing.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @param transform - The transforms in scope for the layer
 * @param declaration - The layer's `usermeta.maidr` block, when it declared one
 * @param seriesRef - How the author can find this layer, for warnings
 * @returns The fields to read, or `null` when the spec names no regions
 */
function resolveChoroplethFields(
  encoding: VegaLiteEncoding,
  transform: VegaLiteTransform[] | undefined,
  declaration: ChoroplethDeclaration | undefined,
  seriesRef: string,
): ChoroplethFields | null {
  const valueChannel = encoding.color ?? encoding.fill;
  const value = declaration?.value ?? valueChannel?.field;
  if (value === undefined) {
    console.warn(
      `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "choropleth" on `
      + `${seriesRef} has no colour or fill field to shade the regions by and `
      + `names none with "value"; the map is left unread.`,
    );
    return null;
  }

  const region = declaration?.region
    ? { field: declaration.region, label: declaration.region }
    : resolveRegionSource(encoding, transform, valueChannel?.field);
  if (!region) {
    console.warn(
      `[maidr/vegalite] A geoshape map on ${seriesRef} names its regions `
      + `nowhere MAIDR can read: add the "lookup" transform that joins the `
      + `values on, a "tooltip" naming the region field, or a `
      + `usermeta.maidr block declaring "region". The map is left unread.`,
    );
    return null;
  }

  return {
    region: region.field,
    regionLabel: region.label,
    value,
    valueLabel: declaration?.value !== undefined || !valueChannel
      ? value
      : getAxisLabel(valueChannel),
    valueChannel: declaration?.value === undefined ? valueChannel : undefined,
    declaration,
  };
}

/**
 * Read one region per row: what it is called and the value shading it.
 *
 * A row the join left unmatched carries no value — Vega still draws the
 * geometry, unshaded — and is dropped rather than shaded with a stand-in:
 * a region announced as zero is a claim the map does not make. Dropping it
 * costs the layer its highlighting when it happens, since the regions then
 * no longer line up one-to-one with the drawn shapes, so say so.
 *
 * `lon`/`lat` are read only from a declaration. A projection is not
 * inverted to synthesise them: with the pair the reader walks the map by
 * compass direction, and with a *wrong* pair they walk a map that does not
 * exist, so the centroids come from the author or not at all.
 *
 * @param rows - The layer's resolved rows
 * @param fields - The columns this layer reads
 * @param seriesRef - How the author can find this layer, for warnings
 * @returns One region per readable row, in data-flow order
 */
function extractChoroplethData(
  rows: Record<string, unknown>[],
  fields: ChoroplethFields,
  seriesRef: string,
): ChoroplethPoint[] {
  const { declaration } = fields;
  const resolved = new Set<string>();
  const points: ChoroplethPoint[] = [];

  for (const row of rows) {
    const name = readFieldPath(row, fields.region);
    if (name !== undefined && name !== null) {
      resolved.add('region');
    }
    const read = fields.valueChannel
      ? readEncodedValue(row, fields.valueChannel, fields.value)
      : readFieldPath(row, fields.value);
    if (read !== undefined && read !== null) {
      resolved.add('value');
    }

    const shaded = Number(read);
    if (name === undefined || name === null || !Number.isFinite(shaded)) {
      continue;
    }

    const point: ChoroplethPoint = {
      x: typeof name === 'number' ? name : String(name),
      y: shaded,
    };
    if (declaration) {
      const lon = toDegrees(resolveFieldRef(row, declaration.lon, 'lon'));
      const lat = toDegrees(resolveFieldRef(row, declaration.lat, 'lat'));
      // Each half is tracked on its own, because the diagnostic answers a
      // different question than the payload does: whether *this* name found
      // degrees on the row. Tracking the pair together makes a correctly
      // named `lon` report as missing whenever `lat` is the typo, pointing
      // the author at the one field that was right.
      if (lon !== undefined) {
        resolved.add('lon');
      }
      if (lat !== undefined) {
        resolved.add('lat');
      }
      // Both or neither: half a centroid places a region nowhere, and
      // `ChoroplethTrace` bands the map only when every region has the pair.
      if (lon !== undefined && lat !== undefined) {
        point.lon = lon;
        point.lat = lat;
      }
    }
    points.push(point);
  }

  if (points.length < rows.length) {
    console.warn(
      `[maidr/vegalite] ${rows.length - points.length} of ${rows.length} `
      + `geoshape features on ${seriesRef} carry no value to announce and were `
      + `dropped; the remaining regions no longer line up with the drawn `
      + `shapes, so this layer is not highlighted.`,
    );
  }
  reportUnresolvedRefs(declaration, resolved, seriesRef);
  return points;
}

/**
 * Report every field the author named that no row of the layer carried.
 *
 * An explicit {@link FieldRef} is used verbatim, so a typo resolves to
 * nothing on every row and the fact is quietly left out of the payload.
 * Saying which name missed is what turns that into something the author can
 * fix.
 *
 * @param declaration - The layer's declaration, when it carried one
 * @param resolved - The canonical names that resolved on at least one row
 * @param seriesRef - How the author can find this layer
 */
function reportUnresolvedRefs(
  declaration: ChoroplethDeclaration | undefined,
  resolved: Set<string>,
  seriesRef: string,
): void {
  if (!declaration) {
    return;
  }
  const named: [string, string | undefined][] = [
    ['region', declaration.region],
    ['value', declaration.value],
    ['lon', declaration.lon],
    ['lat', declaration.lat],
  ];
  for (const [canonical, ref] of named) {
    if (ref !== undefined && !resolved.has(canonical)) {
      warnUnresolvedRef(
        { adapter: DECLARATION_ADAPTER, seriesRef },
        ref,
        canonical,
      );
    }
  }
}

/**
 * Apply a `usermeta.maidr` block's `type` over the mark's own reading.
 *
 * A declaration outranks every heuristic, but only where the library
 * construct can back it: Vega-Lite says what most of its marks are, and the
 * two things a spec cannot say for itself here are that a `geoshape` is a
 * choropleth when no colour encoding shades it, and that a `line` (or a
 * `trail`, or a stepped line) of precision against recall is a
 * precision-recall curve. The curve keeps the line's own reading here -- the
 * same points, the same paths -- and is announced as a curve by the line
 * branch of {@link convertLayer}. Anything else declared is
 * reported against what was actually drawn and read as the undeclared
 * chart, per the disagreement rule — never thrown, and never announced as a
 * chart the marks do not draw.
 *
 * @param declaration - The layer's declaration, when it carried one
 * @param mark - The layer's mark
 * @param resolved - What the mark and its encoding resolved to
 * @param seriesRef - How the author can find this layer
 * @param isLayered - Whether the layer is a child of a layered spec
 * @returns The type to read the layer as
 */
function applyDeclaredType(
  declaration: MaidrTraceDeclaration | null,
  mark: string,
  resolved: TraceType | null,
  seriesRef: string,
  isLayered = false,
): TraceType | null {
  if (!declaration || declaration.type === resolved) {
    return resolved;
  }
  if (declaration.type === TraceType.CHOROPLETH && mark === 'geoshape') {
    return TraceType.CHOROPLETH;
  }
  if (declaration.type === TraceType.PR_CURVE
    && (resolved === TraceType.LINE || resolved === TraceType.STEP)) {
    return resolved;
  }
  // A fan chart is read before its layers are, by `convertDeclaredFans`,
  // which has already said why one it could not read was refused; the line
  // it was written on stays a line.
  if (declaration.type === TraceType.PERCENTILE_BAND && resolved === TraceType.LINE) {
    if (!isLayered) {
      console.warn(
        `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "percentile_band" on ${seriesRef} `
        + 'names bands that are sibling layers, and this line has none; declare it on the median '
        + 'line of a layered spec. Reading it as the undeclared chart.',
      );
    }
    return resolved;
  }
  console.warn(
    `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "${declaration.type}" `
    + `on ${seriesRef} names a chart this adapter cannot read from a "${mark}" `
    + `mark; reading it as the undeclared chart.`,
  );
  return resolved;
}

/**
 * Report a declaration written on a spec node that becomes no single layer.
 *
 * A declaration says what **one** layer means. On a `layer`, `concat`,
 * `facet` or `repeat` parent it names none of the several layers below it,
 * and guessing which one it meant would announce the wrong half of a
 * composite map as the chart. Move it down onto the child it describes.
 *
 * Called at every point a composite node is descended into, not only on the
 * entry spec: a concat child or a faceted child can itself be a `layer`, and
 * a declaration stranded on one of those is as unusable as on the outer
 * node. Each call site fires once per node, so a misplaced declaration is
 * reported once however many panels the node expands into.
 *
 * @param spec - The spec about to be converted
 */
function warnCompositeDeclaration(spec: VegaLiteSpec): void {
  if (spec.usermeta?.maidr === undefined) {
    return;
  }
  const composite = spec.layer ?? spec.hconcat ?? spec.vconcat ?? spec.concat
    ?? spec.facet ?? spec.repeat;
  if (composite === undefined) {
    return;
  }
  console.warn(
    `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration on a composite spec `
    + `names no one layer; move it onto the layer, concat or facet child it `
    + `describes. Ignored.`,
  );
}

/**
 * Pairs each `text` layer that labels another with the layer it labels.
 *
 * Vega-Lite's way of labelling points is a `layer:` of the mark and a `text`
 * on the same two positional channels. Both halves satisfy the labelled
 * scatter test in {@link resolveTraceType}, so read independently the figure
 * comes back with two scatters over one set of points -- the same numbers
 * announced twice, once with names and once without.
 *
 * The labels belong *on* the points rather than beside them, which is what
 * the Observable adapter's function of this name does (#1124). That one
 * pairs by DOM geometry because Plot hands it no data; here the spec says
 * outright which rows both layers draw, so they are paired by field.
 *
 * Told by the fields, not by the order: a label layer may be written before
 * or after the mark it labels, and a `text` layer over *different* channels
 * is a chart of its own rather than an annotation.
 *
 * Any non-`text` sibling is claimed, not only one that would itself read as
 * a scatter. A `line` with per-point annotations over the same two channels
 * is the same double-announcement -- the coordinates are the line's, and the
 * text is written on top of them -- so what matters is that another mark
 * already draws those positions, not what that mark resolved to.
 *
 * Only a scatter ends up *carrying* the names, though the channel is handed
 * over either way; see the note at the assignment.
 *
 * Two `text` layers over one mark is a degenerate spec this does not try to
 * reconcile: the last one wins, since `names` is keyed by the labelled
 * layer. Both are still claimed, so neither is announced twice.
 *
 * @param specs - The layered spec's children
 * @param parentEncoding - Encoding hoisted onto the layered parent
 * @returns The `text` layers to skip, and the `text` channel each labelled
 * layer should be converted with
 */
function labelOverlays(
  specs: VegaLiteSpec[],
  parentEncoding: VegaLiteEncoding | undefined,
): { claimed: Set<number>; names: Map<number, VegaLiteEncoding['text']> } {
  const claimed = new Set<number>();
  const names = new Map<number, VegaLiteEncoding['text']>();

  specs.forEach((spec, index) => {
    if (getMarkType(spec) !== 'text')
      return;

    const labels: VegaLiteEncoding = { ...parentEncoding, ...spec.encoding };
    if (!hasField(labels.x) || !hasField(labels.y))
      return;

    specs.forEach((sibling, at) => {
      if (at === index || getMarkType(sibling) === 'text' || claimed.has(index))
        return;
      const drawn: VegaLiteEncoding = { ...parentEncoding, ...sibling.encoding };
      if (drawn.x?.field !== labels.x?.field || drawn.y?.field !== labels.y?.field)
        return;

      claimed.add(index);

      // The names are handed to the labelled layer whatever it is, and only
      // a scatter ends up carrying them: `ScatterPoint.label` is the one
      // field in the grammar that holds a name, and `extractScatterData`
      // the one extractor that reads `encoding.text`. A `bar` or `line`
      // underneath is given the channel and ignores it, so its payload is
      // unchanged and its labels stay declined.
      //
      // Guarding on `resolveTraceType(...) === SCATTER` here was tried and
      // removed: no test could tell the two apart, because nothing else
      // reads the channel. The outcome is pinned by the bar and line cases
      // in `labelledText.test.ts` instead, which is where it would be
      // noticed if another extractor ever started reading it.
      names.set(at, labels.text);
    });
  });

  return { claimed, names };
}

/**
 * Convert a segment layer and the dot layer that follows it into the one
 * chart they draw together.
 *
 * Vega-Lite has no lollipop mark and no dumbbell mark: both are authored as
 * a `layer:` of a segment and its dots. Read layer by layer, the segment is
 * dropped — a `rule` with one positional field resolves to no trace type,
 * which is every stem this pairs — and the dots are announced as a scatter,
 * so the chart loses the thing it is drawn to show: the stem's magnitude, or
 * the gap between the pair.
 *
 * This pass runs *before* per-layer conversion, which is what keeps a genuine
 * ranged dot plot reading as a dumbbell now that a `rule` spanning two bounds
 * has a reading of its own (#1122).
 *
 * The two are told apart by the data. Two values at every category, told
 * apart by a grouping field, is a dumbbell; one value at each is a
 * lollipop, whose stem runs from the baseline and carries no second
 * magnitude of its own.
 *
 * The highlight goes on the **segment** layer in both cases: it is one
 * element per row (Vega draws one `<path>` per `detail` group, one `<line>`
 * per rule) and it spans what the reader is being told, where a dot layer
 * holds two elements per dumbbell row.
 *
 * @param specs - The layered spec's children
 * @param index - Position of the candidate segment layer
 * @param view - The compiled view, when one was supplied
 * @param parentEncoding - Encoding hoisted onto the layered parent
 * @param place - Where the layered spec is drawn
 * @returns The collapsed layer, or `null` when this is not such a pair
 */
function convertPairedLayers(
  specs: VegaLiteSpec[],
  index: number,
  view: VegaView | undefined,
  parentEncoding: VegaLiteEncoding | undefined,
  place: LayerPlace,
): MaidrLayer | null {
  const connectorSpec = specs[index];
  const dotSpec = specs[index + 1];
  if (!dotSpec)
    return null;

  const connectorMark = getMarkType(connectorSpec);
  const dotMark = getMarkType(dotSpec);
  if (!connectorMark || !isConnectorMark(connectorMark) || !isDotMark(dotMark))
    return null;

  const connectorEncoding: VegaLiteEncoding = { ...parentEncoding, ...connectorSpec.encoding };
  const dotEncoding: VegaLiteEncoding = { ...parentEncoding, ...dotSpec.encoding };

  // Both layers must draw the same two channels of the same data, or they
  // are two charts that happen to be stacked — a mean rule over a
  // histogram, an annotation over a scatter.
  const channels = resolveCategoryChannels(dotEncoding);
  if (!channels
    || connectorEncoding.x?.field !== dotEncoding.x?.field
    || connectorEncoding.y?.field !== dotEncoding.y?.field) {
    return null;
  }

  // A `line` connector only connects when it says what it joins. Vega-Lite's
  // ranged dot plot draws one path per category by naming that category in
  // `detail`; a `line` under a dot layer without it is the ordinary
  // line-with-markers idiom, whose colour series a dumbbell reading would
  // announce as the two ends of a comparison nobody drew — a two-series line
  // over an ordinal x, one row per category per series, satisfies every other
  // test here. A `rule` needs no such proof: it is one segment per row by
  // construction, and it draws no series of its own.
  if (connectorMark === 'line' && connectorEncoding.detail?.field !== channels.catField) {
    return null;
  }

  const connector = layerName(specs, index, place);
  const selectors = inPanelScope(buildSelector(connectorMark, [compiledName(connector, 'marks')]), place);
  const axes: MaidrLayer['axes'] = {
    x: getAxisConfig(dotEncoding.x),
    y: getAxisConfig(dotEncoding.y),
  };

  const dots = layerUnitPlace(specs, index + 1, place);
  const dotRows = pairedLayerRows(dotSpec, index + 1, view, dots.view, place);
  const dumbbell = extractDumbbellData(
    dotRows,
    dotEncoding,
    readScaleDomain(view, 'color', dots.scopes),
  );
  if (dumbbell) {
    const layer: MaidrLayer = {
      id: String(index),
      type: TraceType.DUMBBELL,
      selectors,
      axes,
      data: dumbbell,
    };
    if (channels.isHorizontal)
      layer.orientation = Orientation.HORIZONTAL;
    return layer;
  }

  // A lollipop's stem runs from the baseline to the value, so it carries no
  // second bound of its own; one that does is a segment between two
  // measured values, which is a chart this pass has no reading for.
  if (connectorMark !== 'rule'
    || hasField(connectorEncoding.x2) || hasField(connectorEncoding.y2)) {
    return null;
  }

  // The stem's own rows, so the points line up with the elements the
  // selector resolves to.
  const rows = pairedLayerRows(connectorSpec, index, view, connector, place);
  if (rows.length === 0)
    return null;

  // One stem per category. Several rows at one category is a strip plot or
  // a grouped chart, whose repeated categories a lollipop reading would
  // announce as if they were distinct — the dots read better as the dot
  // plot they are, which is what the ordinary per-layer path produces.
  const categories = new Set(rows.map(row => String(row[channels.catField] ?? '')));
  if (categories.size !== rows.length)
    return null;

  const layer: MaidrLayer = {
    id: String(index),
    type: TraceType.LOLLIPOP,
    selectors,
    axes,
    data: extractBarData(rows, connectorEncoding, channels.isHorizontal),
  };
  if (channels.isHorizontal)
    layer.orientation = Orientation.HORIZONTAL;
  return layer;
}

/**
 * Whether an `errorband` draws the interquartile range.
 *
 * Measured on vega-lite 5.23.0 (`compositemark/errorbar.js`): an `extent`
 * of `iqr` aggregates `lower_<field>` as `q1`, `upper_<field>` as `q3` and
 * `center_<field>` as the `median`, whatever `center` says -- and a `center`
 * of `median` with no `extent` picks `iqr` for it. Every other extent is a
 * mean plus or minus a spread, which no quantile names.
 *
 * @param spec - The candidate layer
 * @returns True for an interquartile band
 */
function isInterquartileBand(spec: VegaLiteSpec): boolean {
  if (getMarkType(spec) !== 'errorband' || !spec.mark || typeof spec.mark === 'string')
    return false;
  const { extent, center } = spec.mark;
  return extent === 'iqr' || (extent === undefined && center === 'median');
}

/**
 * Whether an encoding draws one series: no channel but the two positions
 * and the tooltip is bound to a field, so nothing splits the rows.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns True when the layer draws one band or one line
 */
function drawsOneSeries(encoding: VegaLiteEncoding): boolean {
  return Object.entries(encoding).every(([channel, def]) =>
    channel === 'x' || channel === 'y' || channel === 'tooltip'
    || !hasField(def as VegaLiteChannelDef | undefined));
}

/**
 * Convert an interquartile `errorband` and the median line drawn through it
 * into the one percentile band they draw together.
 *
 * Vega-Lite's own recipe for a band around a centre line is a `layer:` of
 * an `errorband` and a `line`, and read layer by layer it loses what the
 * chart is for: the band announces a mean with an interval it is not, and
 * the line is a second series sounding the same median again. When the band
 * is the interquartile range and the line is the median of the same column
 * over the same x, the pair *is* a fan chart with one band -- quantiles
 * 0.25, 0.5 and 0.75 at every x -- which `percentile_band` reads.
 *
 * Every condition is one the chart states rather than one inferred:
 *
 *   - the band's `extent` is `iqr` (see {@link isInterquartileBand});
 *   - the line's y is the `median` of the band's y field, over the band's x
 *     field, quantitative, and the two layers share their data and add no
 *     transform of their own;
 *   - neither layer splits into series, so there is one band and one line;
 *   - the compiled band rows carry `lower_`, `center_` and `upper_` columns
 *     for the y field -- which also proves the band is vertical -- and the
 *     line's median at every x is the band's centre there. Without a
 *     compiled view there are no such columns, and no quartile is computed
 *     here: Vega's quartile method is Vega's to apply.
 *
 * Measured on vega-lite 5.23.0 with vega 5.33.1, `[band, line]` compiles
 * the band's area into `g.mark-area.layer_0_layer_0_marks` -- a composite
 * mark is a layer of its own, so its part is nested one level down -- and
 * the line into `g.mark-line.layer_1_marks`; both mark datasets carry the
 * same aggregated rows, `{step, median_loss, center_loss, lower_loss,
 * upper_loss}`. The selectors are the band outermost first, then the median
 * line, which is the per-band shape `PercentileBandTrace` reads.
 *
 * @param specs - The layered spec's children, with the parent's data inherited
 * @param index - Position of the first layer of the candidate pair
 * @param view - The compiled view, when one was supplied
 * @param parentEncoding - Encoding hoisted onto the layered parent
 * @param place - Where the layered spec is drawn
 * @returns The band, or `null` when this is not such a pair
 */
function convertMedianBand(
  specs: VegaLiteSpec[],
  index: number,
  view: VegaView | undefined,
  parentEncoding: VegaLiteEncoding | undefined,
  place: LayerPlace,
): MaidrLayer | null {
  const first = specs[index];
  const second = specs[index + 1];
  if (!view || !second)
    return null;

  const bandAt = isInterquartileBand(first) ? index : isInterquartileBand(second) ? index + 1 : -1;
  const lineAt = bandAt === index ? index + 1 : index;
  if (bandAt < 0 || getMarkType(specs[lineAt]) !== 'line')
    return null;
  const bandSpec = specs[bandAt];
  const lineSpec = specs[lineAt];
  if (bandSpec.transform || lineSpec.transform || bandSpec.data !== lineSpec.data)
    return null;

  const bandEncoding: VegaLiteEncoding = { ...parentEncoding, ...bandSpec.encoding };
  const lineEncoding: VegaLiteEncoding = { ...parentEncoding, ...lineSpec.encoding };
  const xField = bandEncoding.x?.field;
  const yField = bandEncoding.y?.field;
  if (!xField || !yField
    || bandEncoding.x?.type !== 'quantitative' || lineEncoding.x?.type !== 'quantitative'
    || bandEncoding.x?.aggregate != null || bandEncoding.x?.bin
    || bandEncoding.y?.aggregate != null || bandEncoding.y?.bin
    || lineEncoding.x?.field !== xField || lineEncoding.x?.aggregate != null || lineEncoding.x?.bin
    || lineEncoding.y?.field !== yField || lineEncoding.y?.aggregate !== 'median'
    || !drawsOneSeries(bandEncoding) || !drawsOneSeries(lineEncoding)
    || getStepDirection(lineSpec)) {
    return null;
  }

  // An `errorband` is a composite mark, a layer of its parts, so its band
  // is drawn a level down.
  const band = compiledName(layerName(specs, bandAt, place), 'layer_0');
  const line = layerName(specs, lineAt, place);
  const bandRows = drawnMarkRows(view, band, place) ?? [];
  const lineRows = drawnMarkRows(view, line, place) ?? [];
  if (bandRows.length === 0 || bandRows.length !== lineRows.length)
    return null;

  const medians = new Map<number, number>();
  for (const row of lineRows) {
    const x = row[xField];
    const median = Number(readEncodedValue(row, lineEncoding.y, yField));
    if (typeof x !== 'number' || !Number.isFinite(x) || !Number.isFinite(median) || medians.has(x))
      return null;
    medians.set(x, median);
  }

  const points: PercentileBandPoint[] = [];
  for (const row of bandRows) {
    const x = row[xField];
    const lower = row[`lower_${yField}`];
    const center = row[`center_${yField}`];
    const upper = row[`upper_${yField}`];
    if (typeof x !== 'number' || typeof lower !== 'number' || typeof center !== 'number'
      || typeof upper !== 'number') {
      return null;
    }
    const median = medians.get(x);
    if (median === undefined || Math.abs(median - center) > 1e-9 * Math.max(1, Math.abs(center)))
      return null;
    points.push({
      x,
      quantiles: [
        { level: 0.25, value: lower },
        { level: 0.5, value: median },
        { level: 0.75, value: upper },
      ],
    });
  }
  // In the order the line joins them, which is along x.
  points.sort((a, b) => (a.x as number) - (b.x as number));

  return {
    id: String(index),
    type: TraceType.PERCENTILE_BAND,
    selectors: [
      inPanelScope(`g.${markToCssClass('errorband')}.role-mark.${compiledName(band, 'marks')} > path`, place),
      inPanelScope(`g.${markToCssClass('line')}.role-mark.${compiledName(line, 'marks')} > path`, place),
    ],
    axes: {
      x: getAxisConfig(bandEncoding.x),
      y: getAxisConfig(bandEncoding.y),
    },
    data: points,
  };
}

/** A declared fan chart, converted, and the layers it took its bands from. */
interface DeclaredFan {
  layer: MaidrLayer;
  bands: number[];
}

/**
 * Every fan chart a layered spec declares: a `line` layer whose `usermeta`
 * block is a `percentile_band`, with the sibling layers it names as its
 * bands.
 *
 * A band is an `area` -- or an `errorband` given its own bounds -- whose `y`
 * and `y2` are the band's two edges, named by the Vega-Lite `name` it was
 * given. Nothing in it says which quantiles those edges are, so the median
 * declares them, and the shared validator holds them to the co-located
 * block's rules. The edges are matched to the median by x. A band naming no
 * sibling, a sibling drawing no `y`/`y2` range over the median's x, or one
 * another fan already reads, is reported and left out.
 *
 * Measured on vega-lite 5.23.0 with vega 5.33.1: a layer named `p5-95`
 * compiles its marks into `g.mark-area.role-mark.p5_95_marks`, an `errorband`
 * one level down into `p25_75_layer_0_marks`, and an unnamed line into
 * `layer_<i>_marks`, each one `<path>`. Those are the selectors, one per band
 * outermost first, then the median's line.
 *
 * @param specs - The layered spec's children, with the parent's data inherited
 * @param view - The compiled view, when one was supplied
 * @param parentEncoding - Encoding hoisted onto the layered parent
 * @param place - Where the layered spec is drawn
 * @returns The fans, keyed by the median layer's index
 */
function convertDeclaredFans(
  specs: VegaLiteSpec[],
  view: VegaView | undefined,
  parentEncoding: VegaLiteEncoding | undefined,
  place: LayerPlace,
): Map<number, DeclaredFan> {
  const fans = new Map<number, DeclaredFan>();
  const used = new Set<number>();
  specs.forEach((spec, index) => {
    if (spec.usermeta?.maidr?.type !== TraceType.PERCENTILE_BAND)
      return;
    const seriesRef = `layer ${index}`;
    const declaration = readDeclarationSlot(spec.usermeta, { adapter: DECLARATION_ADAPTER, seriesRef });
    if (declaration?.type !== TraceType.PERCENTILE_BAND)
      return;
    const encoding: VegaLiteEncoding = { ...parentEncoding, ...spec.encoding };
    const xField = encoding.x?.field;
    const yField = encoding.y?.field;
    if (getMarkType(spec) !== 'line' || !xField || !yField || !drawsOneSeries(encoding)
      || encoding.y?.aggregate != null || encoding.x?.aggregate != null) {
      console.warn(
        `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "percentile_band" on ${seriesRef} `
        + 'needs an unaggregated line drawing one median; reading it as the undeclared chart.',
      );
      return;
    }
    const fan = convertDeclaredFan(specs, index, declaration, encoding, view, used, place);
    // A fan drawing nothing, as in a facet's panel its own filter keeps it out
    // of, is no chart there, and its layers draw nothing either.
    if ((fan.layer.data as PercentileBandPoint[]).length === 0)
      return;
    used.add(index);
    fan.bands.forEach(band => used.add(band));
    fans.set(index, fan);
  });
  return fans;
}

/**
 * One declared fan chart, its median at `index`. See {@link convertDeclaredFans}.
 *
 * @param specs - The layered spec's children
 * @param index - The median layer's position
 * @param declaration - Its validated block
 * @param encoding - Its encoding, merged with the parent's
 * @param view - The compiled view, when one was supplied
 * @param used - The layers other fans already read
 * @param place - Where the layered spec is drawn
 * @returns The fan
 */
function convertDeclaredFan(
  specs: VegaLiteSpec[],
  index: number,
  declaration: PercentileBandDeclaration,
  encoding: VegaLiteEncoding,
  view: VegaView | undefined,
  used: Set<number>,
  place: LayerPlace,
): DeclaredFan {
  const spec = specs[index];
  const xField = encoding.x?.field ?? 'x';
  const yField = encoding.y?.field ?? 'y';
  const refuse = (series: string, why: string): undefined => {
    console.warn(
      `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "percentile_band" on layer ${index} `
      + `names layer "${series}" as a band, ${why}; emitting the layer without it.`,
    );
    return undefined;
  };

  const bands = [...declaration.bands]
    .sort((a, b) => a.lower - b.lower)
    .map((band) => {
      const at = specs.findIndex((one, i) => i !== index && one.name === band.series);
      if (at < 0)
        return refuse(band.series, 'which no sibling layer is named');
      if (used.has(at))
        return refuse(band.series, 'which another fan already reads');
      const mark = getMarkType(specs[at]);
      const bandEncoding: VegaLiteEncoding = { ...specs[at].encoding };
      const low = bandEncoding.y?.field;
      const high = bandEncoding.y2?.field;
      if ((mark !== 'area' && mark !== 'errorband') || !low || !high
        || bandEncoding.x?.field !== xField || bandEncoding.y?.aggregate != null) {
        return refuse(band.series, 'which draws no "y" to "y2" range over the median\'s x');
      }
      used.add(at);
      // An `errorband` is a composite mark, a layer of its parts, so its
      // band is drawn a level down.
      const area = mark === 'area' ? layerName(specs, at, place) : compiledName(layerName(specs, at, place), 'layer_0');
      const rows = pairedLayerRows(specs[at], at, view, area, place, [low, high]);
      const edges = new Map<string, { low: number | null; high: number | null }>();
      for (const row of rows) {
        const lowValue = Number(row[low]);
        const highValue = Number(row[high]);
        edges.set(String(row[xField]), {
          low: Number.isFinite(lowValue) ? lowValue : null,
          high: Number.isFinite(highValue) ? highValue : null,
        });
      }
      return { at, lower: band.lower, upper: band.upper, edges, selector: inPanelScope(`g.${markToCssClass('area')}.role-mark.${compiledName(area, 'marks')} > path`, place) };
    })
    .filter(band => band !== undefined);

  const line = layerName(specs, index, place);
  const medianRows = pairedLayerRows(spec, index, view, line, place, [xField, yField]);
  const data: PercentileBandPoint[] = [];
  for (const row of medianRows) {
    const x = row[xField];
    const median = Number(readEncodedValue(row, encoding.y, yField));
    if ((typeof x !== 'number' && typeof x !== 'string') || !Number.isFinite(median))
      continue;
    const quantiles: PercentileBandQuantile[] = [{ level: 0.5, value: median }];
    for (const band of bands) {
      const edge = band.edges.get(String(x));
      quantiles.push(
        { level: band.lower, value: edge?.low ?? null },
        { level: band.upper, value: edge?.high ?? null },
      );
    }
    data.push({ x, quantiles });
  }
  // In the order the line joins them, which is along x when x is a number.
  if (data.every(point => typeof point.x === 'number'))
    data.sort((a, b) => (a.x as number) - (b.x as number));

  return {
    layer: {
      id: String(index),
      type: TraceType.PERCENTILE_BAND,
      ...(declaration.title !== undefined ? { title: declaration.title } : {}),
      ...(declaration.name !== undefined ? { name: declaration.name } : {}),
      selectors: [
        ...bands.map(band => band.selector),
        inPanelScope(`g.${markToCssClass('line')}.role-mark.${compiledName(line, 'marks')} > path`, place),
      ],
      axes: { x: getAxisConfig(encoding.x), y: getAxisConfig(encoding.y) },
      data,
    },
    bands: bands.map(band => band.at),
  };
}

// ---------------------------------------------------------------------------
// Layer conversion
// ---------------------------------------------------------------------------

/**
 * The layer types whose colour field is a dimension of their own, which the
 * layer's z axis names: the series of a segmented bar or of a line, the value
 * of a heatmap cell.
 */
const NAMED_BY_COLOR = new Set<TraceType>([
  TraceType.STACKED,
  TraceType.DODGED,
  TraceType.NORMALIZED,
  TraceType.HEATMAP,
  TraceType.LINE,
  TraceType.AREA,
  TraceType.STEP,
  TraceType.SMOOTH,
  TraceType.STACKED_AREA,
  TraceType.NORMALIZED_AREA,
  TraceType.BUMP,
]);

/**
 * What a layer's colour field is called, as its legend titles it: the
 * channel's `title`, or the field itself, which is what Vega-Lite writes over
 * the legend when no title is given.
 *
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The label, or `undefined` when no colour field is bound
 */
function colorFieldLabel(encoding: VegaLiteEncoding): string | undefined {
  const channel = encoding.color ?? encoding.fill;
  // A count has no field: the legend titles it as written, or as Vega-Lite
  // does when nothing is.
  if (!hasField(channel))
    return channel?.aggregate === 'count' ? channel.title || 'Count of Records' : undefined;
  // `||`, not `??`: an empty title falls back to the field, as
  // `resolveSeriesDimensionLabel` does.
  return channel?.title || channel?.field;
}

/**
 * The marks Vega-Lite splits into series, or stacks, by any field a mark
 * property channel is bound to.
 */
const SPLIT_BY_ANY_CHANNEL = new Set(['line', 'trail', 'area', 'bar']);

/**
 * An encoding whose marks are split by `stroke` or `strokeDash` rather than
 * by colour, with that channel read as the colour channel.
 *
 * Vega-Lite draws a line per value of a field bound to `stroke` or
 * `strokeDash`, stacks bars and areas by one, and gives it a legend, as it
 * does for `color`. The converter reads a layer's series off `color` and
 * `fill` alone, so a chart split by one of the other two only was read as
 * one series: a line ran through every group's points in row order, and bars
 * stacked by `stroke` were read as one bar per segment. Read as the colour
 * channel, it splits the series, names each one, and names what it splits
 * them by with its legend's title (`colorFieldLabel`).
 *
 * Left alone when `color` or `fill` already splits the marks, and for the
 * marks a stroke only outlines.
 *
 * @param mark - The layer's mark
 * @param encoding - The layer's encoding, merged with any parent's
 * @returns The encoding, `color` taken from the channel that splits it
 */
function withSeriesChannel(mark: string, encoding: VegaLiteEncoding): VegaLiteEncoding {
  if (!SPLIT_BY_ANY_CHANNEL.has(mark) || hasField(encoding.color) || hasField(encoding.fill))
    return encoding;
  const split = [encoding.stroke, encoding.strokeDash].find(hasField);
  return split ? { ...encoding, color: split } : encoding;
}

function convertLayerSpec(
  spec: VegaLiteSpec,
  index: number,
  view: VegaView | undefined,
  parentEncoding: VegaLiteEncoding | undefined,
  isLayered: boolean,
  domOrderOverride: 'series-major' | 'subject-major' | undefined,
  place: UnitPlace,
  rowsOverride?: Record<string, unknown>[],
  parentTransform?: VegaLiteTransform[],
): MaidrLayer | null {
  const mark = getMarkType(spec);
  if (!mark)
    return null;

  // Merge parent encoding (from layered spec) with layer encoding.
  // As the spec declares it until the rows are in hand, and from there as
  // the rows are read: see `withTimeUnitColumns`.
  let encoding = withSeriesChannel(mark, {
    ...parentEncoding,
    ...spec.encoding,
  });

  // A layered spec's own transforms run before every layer's, so the two
  // together are what produced this layer's rows. Only trace resolution
  // reads them: the series naming below deliberately still looks at the
  // layer's own `transform`, since a parent filter narrows every layer
  // alike and so names none of them.
  const transform = parentTransform
    ? [...parentTransform, ...(spec.transform ?? [])]
    : spec.transform;

  // Without a view no transform runs, so a field one makes is in no row, or
  // holds what it held before the transform wrote it, and read anyway its
  // values were all 0. Its layer is read with no rows instead, and left out
  // where it has siblings that read (`convertLayers`). Read before the rows
  // are, which can rename a channel's field.
  const untransformed = view ? [] : calculatedChannelFields(encoding, transform, inlineRowCount(spec));
  if (untransformed.length > 0) {
    untransformed.forEach(field => uncalculatedFields.add(field));
    rowsOverride = [];
  }
  // Nor does a filter run, so the rows it removes were read: a bar the
  // chart does not draw was announced, and the outline went to the next
  // drawn bar (#1863). A filter this can apply to the rows is applied; one
  // it cannot, such as an expression, leaves the layer unread as above.
  const filter = view || untransformed.length > 0 ? undefined : rowFilter(transform, encoding);
  if (filter === null) {
    unappliedFilters.add(true);
    rowsOverride = [];
  }
  const unread = untransformed.length > 0 || filter === null;

  const stepDirection = getStepDirection(spec);

  // `usermeta` is Vega-Lite's own slot for third-party metadata, and the
  // only home a JSON-authored or Altair-produced spec has for a
  // declaration. Read before the mark's own reading, since a declaration
  // outranks every heuristic.
  const seriesRef = `layer ${index}`;
  const declaration = readDeclarationSlot(spec.usermeta, {
    adapter: DECLARATION_ADAPTER,
    seriesRef,
  });
  const traceType = applyDeclaredType(
    declaration,
    mark,
    resolveTraceType(mark, encoding, stepDirection, transform),
    seriesRef,
    isLayered,
  );

  if (!traceType)
    return null;

  const axes: MaidrLayer['axes'] = {
    x: getAxisConfig(encoding.x),
    y: getAxisConfig(encoding.y),
  };

  const layered = isLayered;

  // The marks are drawn under the layer's compiled name (`names.ts`):
  // `marks` for a single view, `layer_<i>_marks` for a layer,
  // `concat_<i>_marks` for a concat child, or the name the view declares. A
  // line or an area drawn with points or a line over it is drawn a level
  // down, as the overlay's path (`markViews`). A single view is looked for
  // under both names; a layer of a layered spec under its own, but for a
  // line's path.
  const units = markViews(spec, place.view, place.cell);
  const ownMarks = compiledName(place.view, 'marks');
  const marks = (layered ? units.slice(0, 1) : units).map(unit => compiledName(unit, 'marks'));
  const pathMarks = units.map(unit => compiledName(unit, 'marks'));

  // A parallel coordinates layer is the one case where the layer index is
  // no guide to the pipeline: the gallery spec draws its axis rules first,
  // so the polylines are layer 1 reading `data_0`. Naming the fold's own
  // columns lets the resolver skip the rule layer's tally table.
  const folded = resolveFoldedAxes(encoding, transform);

  // Faceted callers pre-filter the resolved dataset down to one panel's
  // rows and pass them here, bypassing dataset-name resolution.
  //
  // A concat or repeat child's mark datasets are scoped to its group, out of
  // `view.data()`'s reach, so its rows are found by guessing pipeline names
  // from its position, and a child whose sibling compiles to several tables
  // -- a box plot's eight -- guesses one of the sibling's. Requiring the
  // columns the child reads skips those.
  //
  // A layer's own marks are read first, where they are drawn, when
  // `view.data()` cannot reach them. A concat child's are drawn inside its
  // group. A line, area or trail split into series is drawn one group per
  // series, its marks inside each, so a layer of a layered spec that computes
  // its own column -- a `window` rank, a `calculate` -- was handed a
  // sibling's rows by the guessing, which lack the column, and every value
  // was read as 0. Of a layered spec's layers, only those three are read
  // this way; every other mark is drawn where `view.data()` reaches it and is
  // read as before. Any of the three drawn with points, or an area with a
  // line along it, has its path a level down, as Vega-Lite's overlay names
  // it. Only a plain mark is drawn under these names, a composite's parts
  // being named further down, so a box plot or an error bar keeps the
  // guessing below.
  //
  // A scatter's points are paired with its marks one to one, in the order the
  // marks are drawn, and an `order` channel draws them sorted while its table
  // keeps the rows' own order: read from the table, every point of a single
  // view, a repeated cell or a facet's panel was outlined on another. So a
  // scatter is read where its marks are drawn wherever it sits: through
  // `view.data()` on a single view, from the drawn marks in a repeated cell,
  // and from those inside its panel's cell in a facet.
  const drawnScatter = traceType === TraceType.SCATTER;
  const drawnAsSeries = mark === 'line' || mark === 'area' || mark === 'trail';
  const sceneUnits = place.composite === 'concat' || (layered && drawnAsSeries) || drawnScatter
    ? (drawnAsSeries ? units : units.slice(0, 1))
    : undefined;
  const requiredFields = folded && traceType === TraceType.PARALLEL
    ? [folded.keyColumn, folded.valueColumn]
    : place.composite || place.nested ? columnsReadAsIs(encoding) : undefined;
  const panelFilters = drawnScatter ? place.cellFilters : undefined;
  const panelRows = view && panelFilters ? resolveSceneMarkData(view, place.view, panelFilters, place.cellGroup) : undefined;
  const drawnPanelRows = panelRows && rowsCarryFields(panelRows, columnsReadAsIs(encoding)) ? panelRows : undefined;
  const resolved = withTimeUnitColumns(withParsedDates(drawnPanelRows ?? drawnBandRows(mark, encoding, view, place) ?? rowsOverride ?? resolveData(
    spec,
    index,
    view,
    layered || drawnScatter ? ownMarks : undefined,
    requiredFields,
    // The drawn rows have to carry the columns the layer reads, as a guessed
    // table does where its columns are asked for, so rows of another shape
    // fall through to the guessing rather than being read as zeros.
    sceneUnits && { units: sceneUnits, requiredFields: requiredFields ?? columnsReadAsIs(encoding) },
  ), encoding, spec.data), encoding);
  if (!unread)
    noteDatesDrawnEarly(resolved.rows, encoding, spec.data);
  const rows = filter ? resolved.rows.filter(filter) : resolved.rows;
  // A filter that leaves the layer no row draws nothing, and the layer is
  // left out beside layers that draw, as with a view (#1811).
  const filteredOut = filter !== undefined && filter !== null && rows.length === 0;
  encoding = resolved.encoding;

  let data: MaidrLayer['data'];
  let selectors: MaidrLayer['selectors'];
  let unoutlinedBand = false;
  let orientation: Orientation | undefined;
  let domMapping: MaidrLayer['domMapping'];
  let colourGroups: ColourGroups | undefined;
  // The type the layer is announced as. Almost always the resolved one;
  // a diverging bar is the exception, since nothing but the values says
  // a stacked bar is drawn either side of a baseline.
  let announcedType = traceType;

  switch (traceType) {
    case TraceType.BAR: {
      data = extractBarData(rows, encoding);
      selectors = buildSelector(mark, marks);
      const xIsQuant = encoding.x?.type === 'quantitative'
        || encoding.x?.aggregate != null;
      const yIsQuant = encoding.y?.type === 'quantitative'
        || encoding.y?.aggregate != null;
      if (xIsQuant && !yIsQuant) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    // A dot plot is a bar chart drawn with a point instead of a bar: one
    // category, one magnitude, and the same flip when the value rides x.
    // `BarTrace` serves both, so the extraction is shared — but the flip is
    // read off the *category* channel here, since that is the one a dot
    // plot is identified by.
    case TraceType.DOT: {
      const isHorizontal = isCategorical(encoding.y);
      data = extractBarData(rows, encoding, isHorizontal);
      selectors = buildSelector(mark, marks);
      if (isHorizontal) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    case TraceType.HISTOGRAM: {
      const binnedHorizontally = isBinnedHorizontally(encoding);
      data = extractHistogramData(rows, encoding, binnedHorizontally);
      selectors = buildSelector(mark, marks);
      if (binnedHorizontally) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    case TraceType.STACKED:
    case TraceType.DODGED:
    case TraceType.NORMALIZED: {
      const segments = extractSegmentedData(rows, encoding);
      data = segments;
      selectors = buildSelector(mark, marks);
      // Horizontal segmented bars (x=quantitative, y=nominal) carry the
      // value on x and the category on y. The core SegmentedTrace reads
      // the value from `point.x` only when `orientation` is HORIZONTAL,
      // mirroring the BAR and BOX cases above.
      const xIsQuant = encoding.x?.type === 'quantitative'
        || encoding.x?.aggregate != null;
      const yIsQuant = encoding.y?.type === 'quantitative'
        || encoding.y?.aggregate != null;
      if (xIsQuant && !yIsQuant) {
        orientation = Orientation.HORIZONTAL;
      }
      // `stack: "normalize"` asks *Vega-Lite* to divide, so the rows hold the
      // raw values by definition and the shares exist only on screen. The core
      // divides nothing itself — `NORMALIZED` and `STACKED` announce one
      // payload identically — so without this the reader is pitched the counts
      // while every column is drawn the same height (#965).
      if (traceType === TraceType.NORMALIZED) {
        data = toSegmentedShares(segments, orientation === Orientation.HORIZONTAL);
      }
      // A population pyramid and a Likert chart are both authored as this
      // exact spec — Vega-Lite has no diverging mark — so the two sides
      // are recognised from the values. Stacked only: a normalised bar
      // divides a total and cannot straddle a baseline, and a dodged one
      // places its series side by side rather than either side of it.
      if (traceType === TraceType.STACKED
        && sidesDiverge(segments, orientation === Orientation.HORIZONTAL)) {
        announcedType = TraceType.DIVERGING;
      }
      // Only populate `domMapping` when the caller has explicitly
      // requested an order via `options.domOrder`. When omitted, leave
      // it undefined so bind-time runtime detection (in
      // `vegalite-entry.ts`) can inspect the rendered SVG and choose
      // the right order — Vega's DOM emission depends on the input
      // data row order, not the trace type, so a static fallback here
      // would frequently be wrong.
      if (domOrderOverride) {
        domMapping = determineDomMapping(traceType, domOrderOverride);
      } else if (announcedType === TraceType.DIVERGING) {
        // That detection only runs for the three types it names, so a
        // diverging layer would reach `SegmentedTrace` with no hint and
        // take its row-major default — wrong for the gallery pyramid,
        // whose source rows interleave the two sides. The row order is
        // the DOM order, so it answers the same question the bind-time
        // pass does, from the data the converter already has.
        domMapping = determineDomMapping(
          traceType,
          rowsAreSeriesMajor(rows, encoding.color?.field ?? encoding.fill?.field ?? 'group')
            ? 'series-major'
            : 'subject-major',
        );
      }
      break;
    }
    // A step mark is a line Vega-Lite draws as a staircase, and an area is a
    // line plus a fill that is drawn rather than encoded. Same points, same
    // one-path-per-series geometry, so the extraction is identical for all of
    // them; the stacked area variants differ only in what `AreaTrace`
    // announces on top of it. A bump chart joins the group for the same
    // reason: `BumpTrace` reads the multi-line payload unchanged and
    // differs only in inverting the pitch, since its y axis is a rank. So
    // does a smooth: `SmoothTrace extends LineTrace`, and a `regression` or
    // `loess` fit arrives on the same channels as any other line -- what
    // differs is only that the rows are a model rather than observations,
    // which is what the name carries (#1162). Leaving it out of this group
    // was measured: the layer resolved to `smooth` and then vanished, since
    // the default branch returns null.
    case TraceType.LINE:
    case TraceType.AREA:
    case TraceType.BUMP:
    case TraceType.SMOOTH:
    case TraceType.NORMALIZED_AREA:
    case TraceType.STACKED_AREA:
    case TraceType.STEP: {
      const lineData = extractLineData(rows, encoding);
      data = lineData;
      // Line/area traces expect selectors as string[] (one per series).
      selectors = buildLineSelectors(mark, lineData.length, pathMarks);
      // A precision-recall curve is drawn as an ordinary line, and nothing
      // but what its axes measure says so. `PrCurveTrace` reads the same
      // `LinePoint[][]`, one array per curve, so only the announced type
      // changes -- and only for a layer the author left undeclared.
      if (traceType === TraceType.LINE && declaration?.type === undefined
        && readsAsPrCurve(encoding, lineData)) {
        announcedType = TraceType.PR_CURVE;
      }
      if (declaration?.type === TraceType.PR_CURVE) {
        announcedType = TraceType.PR_CURVE;
        data = declaredPrCurves(lineData, rows, encoding, declaration, seriesRef);
      }
      break;
    }
    // One polyline per observation rather than one per colour, and every
    // column a different quantity. Vega draws one `<path>` per `detail`
    // group, so the per-series selectors line up one to one with the rows.
    case TraceType.PARALLEL: {
      if (!folded) {
        return null;
      }
      const observations = extractParallelData(rows, encoding, folded);
      data = observations;
      selectors = buildLineSelectors(mark, observations.length, pathMarks);
      // The x channel carries the folded key, so it already names what the
      // columns are. The y channel does not name what the numbers are: it
      // reads the normalised column the fold was drawn into, whose name
      // (`norm_val`) describes the drawing rather than the data, and the
      // gallery spec hides its axis outright. Fall back to the fold's own
      // value column, which is what the points now carry.
      axes.y = { label: authoredLabel(encoding.y) ?? folded.valueColumn };
      // What one observation is called, when the spec says.
      const named = encoding.color ?? encoding.fill;
      if (named) {
        axes.z = getAxisConfig(named);
      }
      break;
    }
    case TraceType.SCATTER: {
      // A declaration names the layer as one, so it is read as one.
      if (!declaration) {
        colourGroups = colourGroupsOf(
          rows,
          encoding,
          channel => readScale(view, channel, place.scopes)?.domain(),
        );
      }
      const measure = measureChannelOf(encoding);
      const points = extractScatterData(rows, encoding, { groupField: colourGroups?.field, measure });
      data = points;
      selectors = buildSelector(mark, marks);
      // Named only where a point carries it, so the axis is not announced
      // for a measurement no point has.
      if (measure && points.some(point => point.z !== undefined))
        axes.z = { label: measure.title || measure.field };
      // The compiled scale too: a layered spec's shared one can be set by
      // another layer's encoding.
      for (const channel of ['x', 'y'] as const) {
        if (encoding[channel]?.scale?.type === 'log' || readScale(view, channel, place.scopes)?.type === 'log')
          axes[channel] = { ...axes[channel], scale: 'log' };
      }
      break;
    }
    // The ticks stand on whichever axis is bound; a rug beside the y axis
    // is the horizontal one, and `RugTrace` reads the position off `y`
    // only when told so.
    case TraceType.RUG: {
      const onY = !hasField(encoding.x);
      data = extractRugData(rows, encoding, onY);
      selectors = buildSelector(mark, marks);
      if (onY) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    case TraceType.HEATMAP:
      data = withHeatmapClusters(
        extractHeatmapData(rows, encoding, view, place.scopes),
        declaration?.type === TraceType.HEATMAP ? declaration : undefined,
      );
      selectors = buildSelector(mark, marks);
      break;
    // A map has no positional channels at all, so its axes are named after
    // the two things it does carry: what a region is called, and what
    // shades it.
    case TraceType.CHOROPLETH: {
      const fields = resolveChoroplethFields(
        encoding,
        transform,
        declaration?.type === TraceType.CHOROPLETH ? declaration : undefined,
        seriesRef,
      );
      if (!fields) {
        return null;
      }
      data = extractChoroplethData(rows, fields, seriesRef);
      // Emitted unconditionally: Vega draws one `<path>` per feature, and
      // `ChoroplethTrace` refuses a selector set whose element count does
      // not match the regions it was given, so a map that dropped an
      // unmatched feature degrades to no highlight rather than to the wrong
      // one.
      selectors = buildSelector(mark, marks);
      axes.x = { label: fields.regionLabel };
      axes.y = { label: fields.valueLabel };
      break;
    }
    case TraceType.PIE:
      data = extractPieData(rows, encoding);
      selectors = buildSelector(mark, marks);
      // An arc has no x or y to name the axes after — the pair built above is
      // two empty labels. The slice labels come from the colour channel and
      // the magnitudes from `theta`, so the layer's axes are named after those.
      axes.x = getAxisConfig(encoding.color ?? encoding.fill);
      axes.y = getAxisConfig(encoding.theta);
      break;
    case TraceType.POLAR_AREA: {
      const spokes = extractPolarAreaData(rows, encoding);
      data = spokes;
      // `RadarTrace` extends `LineTrace`, which expects one selector per
      // series — here always one, since a polar area draws one wedge per
      // category rather than one ring per group.
      selectors = buildLineSelectors(mark, spokes.length, pathMarks);
      // An arc has no x or y, exactly as for a pie above: the spokes are
      // named by the colour (or angular) channel and measured by `radius`.
      axes.x = getAxisConfig(encoding.color ?? encoding.fill ?? encoding.theta);
      axes.y = getAxisConfig(encoding.radius);
      break;
    }
    case TraceType.ERROR_BAR: {
      data = extractErrorBarData(rows, encoding, getMarkExtent(spec));
      // The whip of an `errorbar` is one `<line>` per sample, which is what
      // `markToCssClass` points this at. A spec that turns on the
      // composite's optional `ticks` loses its highlight: the extra parts
      // shift the whip out of `layer_<N>_marks`.
      //
      // An `errorband` draws every sample into a single `<path>`, a level
      // down (`layer_<N>_layer_0_marks`), and `ErrorBarTrace` outlines one
      // element per sample, so there is no element to give it. It is given
      // no selector, and the chart says once that it is read without an
      // outline (#1820): its selector matched nothing inside a layer, and
      // the one band on its own, which the trace refused with a warning
      // that the selector resolved to nothing.
      if (mark === 'errorband')
        unoutlinedBand = true;
      else
        selectors = buildSelector(mark, marks);
      if (isHorizontalEncoding(encoding)) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    case TraceType.GANTT: {
      const { rowField, isHorizontal } = resolveRangedFields(encoding);
      // The lane scale's domain carries lanes that no interval fills, which
      // the rows cannot: an unbooked lane is a real row of a schedule and
      // the nested payload exists to express it.
      data = extractGanttData(
        rows,
        encoding,
        readScaleDomain(view, isHorizontal ? 'y' : 'x', place.scopes),
      );
      // Only when the lanes are contiguous in row order — see
      // `lanesFollowRowOrder`. Withholding the selectors leaves the layer
      // unhighlighted; emitting them would highlight another lane's bar.
      if (lanesFollowRowOrder(rows, rowField)) {
        selectors = buildSelector(mark, marks);
      }
      // A schedule drawn the ordinary way runs its bars along x and stacks
      // its lanes down y, which is what `GanttTrace` calls horizontal.
      if (isHorizontal) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    case TraceType.WATERFALL: {
      data = extractWaterfallData(rows, encoding);
      selectors = buildSelector(mark, marks);
      // `WaterfallTrace` carries no orientation: it announces the step's
      // label against `axes.x` and the contribution against `axes.y`. A
      // waterfall drawn along x holds those the other way round, so the two
      // titles swap here — otherwise the step name is announced under the
      // amount axis' title and the amount under the step's.
      if (resolveRangedFields(encoding).isHorizontal) {
        [axes.x, axes.y] = [axes.y, axes.x];
      }
      break;
    }
    case TraceType.BOX: {
      data = extractBoxData(rows, encoding);
      selectors = buildSelector(mark, marks);
      // Vega-Lite boxplot orientation is implicit from encoding type:
      // x=quantitative + y=nominal/ordinal => HORIZONTAL.
      // Mirrors the BAR detection at lines 748-754. maidr core needs the
      // `orientation` field on the layer to (a) interpret axes labels
      // correctly (category axis vs value axis) and (b) switch arrow-key
      // navigation to within-quartile (up/down for horz, left/right for
      // vert). Without this, horizontal boxplots default to vertical-mode
      // navigation (species-to-species) and the screen reader confuses
      // the x and y labels.
      const xIsQuant = encoding.x?.type === 'quantitative'
        || encoding.x?.aggregate != null;
      const yIsQuant = encoding.y?.type === 'quantitative'
        || encoding.y?.aggregate != null;
      if (xIsQuant && !yIsQuant) {
        orientation = Orientation.HORIZONTAL;
      }
      break;
    }
    default:
      return null;
  }

  // Scope selectors to one facet cell. All facet cells share identical
  // mark-group classes (`child_marks` / `child_layer_<j>_marks`), so the
  // only way to address one panel's marks is via the `data-maidr-cell`
  // attribute stamped on the cell's item <g> at bind time.
  const cellScope = place.cellScope;
  if (cellScope) {
    if (typeof selectors === 'string') {
      selectors = scopeSelector(selectors, cellScope);
    } else if (Array.isArray(selectors)) {
      selectors = (selectors as string[]).map(sel => scopeSelector(sel, cellScope));
    }
  }

  // Left unset, the core announces its own placeholder for what the colour
  // splits or shades the marks by -- 'Level', 'Group', 'Competitor' --
  // instead of the title the chart's legend shows.
  if (axes.z === undefined && NAMED_BY_COLOR.has(traceType)) {
    const label = colorFieldLabel(encoding);
    if (label)
      axes.z = { label };
  }

  if (holdsWrittenTimes(rows, encoding)) {
    axes.x = withoutDateFormat(axes.x);
    axes.y = withoutDateFormat(axes.y);
  }

  const layer: MaidrLayer = {
    id: String(index),
    type: announcedType,
    selectors,
    axes,
    data,
  };

  // Naming is independent of the type: an author whose declared type could
  // not be honoured still named this layer, and the two fields are the only
  // way a spec says which of several layers a reader has switched to.
  if (declaration?.title !== undefined) {
    layer.title = declaration.title;
  }
  if (declaration?.name !== undefined) {
    layer.name = declaration.name;
  }
  if (stepDirection && traceType === TraceType.STEP) {
    layer.stepDirection = stepDirection;
  }
  // Said where certain rather than left to `BumpTrace` to measure off the
  // highlight's markers, which it can only once the chart is laid out and then
  // asks for in a console warning. Where not certain, left to be measured.
  if (traceType === TraceType.BUMP) {
    const firstPlace = firstPlaceOf(view, encoding.y, place.scopes, layered);
    if (firstPlace)
      layer.firstPlace = firstPlace;
  }
  if (orientation) {
    layer.orientation = orientation;
  }
  if (domMapping) {
    layer.domMapping = domMapping;
  }
  if (unoutlinedBand) {
    unoutlinedBands.add(layer);
  }
  if (unread || filteredOut) {
    // No point, so nothing to outline.
    delete layer.selectors;
    untransformedLayers.add(layer);
  }

  // The groups of a scatter stay in its one layer, whose selector names
  // every point in the order the points are listed, and MAIDR reads each
  // group on those same marks. Each used to be a layer of its own, which had
  // to name its points by their places among the mark's elements.
  if (colourGroups) {
    layer.scatterGroups = { label: colourGroups.label, levels: colourGroups.levels };
    // Without a view the points are the spec's rows, which are the drawn
    // marks only when nothing drops, adds or reorders them. Outlining
    // another group's point misleads more than no outline does.
    if (view === undefined && layer.selectors !== undefined && !drawsRowsAsListed(rows, encoding, transform)) {
      delete layer.selectors;
      unplacedColourGroups.add(layer);
    }
  }

  return layer;
}

// ---------------------------------------------------------------------------
// Composite views (concat)
// ---------------------------------------------------------------------------

/** How a concat lays its children out. */
type ConcatDirection = 'horizontal' | 'vertical' | 'wrap';

/** A concat's panel, at the row and column of the grid it is read in. */
interface PlacedPanel {
  subplot: MaidrSubplot;
  row: number;
  col: number;
}

/** The panels of a concat, and how many rows and columns they span. */
interface PanelGrid {
  panels: PlacedPanel[];
  rows: number;
  cols: number;
}

/**
 * The children of a concat spec node and how it lays them out, when it is
 * one.
 *
 * @param spec - A spec node
 * @returns Its children and direction, or `undefined` for any other node
 */
function concatChildren(spec: VegaLiteSpec): { specs: VegaLiteSpec[]; direction: ConcatDirection; columns?: number } | undefined {
  if (spec.hconcat)
    return { specs: spec.hconcat, direction: 'horizontal' };
  if (spec.vconcat)
    return { specs: spec.vconcat, direction: 'vertical' };
  if (spec.concat)
    return { specs: spec.concat, direction: 'wrap', columns: spec.columns };
  return undefined;
}

/**
 * Grids placed side by side, their first rows level.
 *
 * @param grids - The grids, left to right
 * @returns The grid they make
 */
function besideEachOther(grids: PanelGrid[]): PanelGrid {
  const panels: PlacedPanel[] = [];
  let cols = 0;
  for (const grid of grids) {
    panels.push(...grid.panels.map(panel => ({ ...panel, col: panel.col + cols })));
    cols += grid.cols;
  }
  return { panels, rows: grids.reduce((most, grid) => Math.max(most, grid.rows), 0), cols };
}

/**
 * Grids placed one under another, their first columns level.
 *
 * @param grids - The grids, top to bottom
 * @returns The grid they make
 */
function underEachOther(grids: PanelGrid[]): PanelGrid {
  const panels: PlacedPanel[] = [];
  let rows = 0;
  for (const grid of grids) {
    panels.push(...grid.panels.map(panel => ({ ...panel, row: panel.row + rows })));
    rows += grid.rows;
  }
  return { panels, rows, cols: grids.reduce((most, grid) => Math.max(most, grid.cols), 0) };
}

/**
 * Convert a concat's children to panels, each where the concat draws it.
 *
 * A child that is itself a concat is read the same way, its own children
 * under the names Vega-Lite gives them (`concat_<i>_concat_<j>`), and
 * its grid takes the child's place in the parent's. A nesting need not make
 * a plain grid -- a column of two charts beside a single one -- so the panels
 * are read in the rows of the grid the nesting makes, as a page is read:
 * left to right along the top row, then the next row down. The column beside
 * a single chart is read as the column's top chart and the single one, then
 * the column's second chart.
 *
 * @param specs - The concat's children
 * @param direction - How the concat lays them out
 * @param columns - For a wrapping `concat`, how many panels make a row
 * @param path - The child indices leading to this concat; empty at the top
 * @param names - What its children are named after
 * @param view - The compiled view, when bound
 * @param domOrder - A caller-supplied DOM order for segmented layers
 * @param counter - The running layer count each layer's dataset is guessed
 * by. Vega names datasets in sequence across the whole compiled spec, in the
 * order Vega-Lite parses its views, depth first, so one count shared by
 * every level keeps that order.
 * @param counter.layer - Its current value
 * @param transform - The transforms of the concats above the children,
 * outermost first, which run before every transform of theirs
 * @returns The panels, or `null` when a child has no layer to read
 */
function placeConcatPanels(
  specs: VegaLiteSpec[],
  direction: ConcatDirection,
  columns: number | undefined,
  path: number[],
  names: ConcatNames,
  view: VegaView | undefined,
  domOrder: 'series-major' | 'subject-major' | undefined,
  counter: { layer: number },
  transform?: VegaLiteTransform[],
): PanelGrid | null {
  const grids: PanelGrid[] = [];
  for (const [i, childSpec] of specs.entries()) {
    // A concat child is a spec node `vegaLiteToMaidr` never sees, so a
    // declaration written on one that is itself composite is caught here or
    // not at all. Once per child, not once per layer.
    warnCompositeDeclaration(childSpec);
    const childPath = [...path, i];
    const child = viewName(childSpec, names.scopes[0], `concat_${i}`);
    const nested = concatChildren(childSpec);
    const repeat = nested ? null : describeRepeat(childSpec);
    let grid: PanelGrid | null;
    if (nested) {
      grid = placeConcatPanels(inheritData(nested.specs, childSpec.data), nested.direction, nested.columns, childPath, { ...names, scopes: [child, ...names.scopes] }, view, domOrder, counter, [...(transform ?? []), ...(childSpec.transform ?? [])]);
    } else if (repeat) {
      grid = repeatGrid(repeatPanels(childSpec, repeat, view, domOrder, { scopes: [child, ...names.scopes], counter, transform, ids: `${childPath.join('_')}_` }));
    } else {
      grid = concatPanel(childSpec, childPath, { child, given: compiledName(names.scopes[0], `concat_${i}`), ...names }, view, domOrder, counter, transform);
    }
    if (!grid)
      return null;
    grids.push(grid);
  }

  if (direction === 'horizontal')
    return besideEachOther(grids);
  if (direction === 'vertical')
    return underEachOther(grids);
  // A wrapping `concat` lays its children out in rows of `columns`; without
  // it, Vega-Lite's default, in a single unbounded row.
  return underEachOther(chunkIntoRows(grids, columns).map(besideEachOther));
}

/**
 * The panels of a repeat that is a concat's child, each where the repeat
 * draws it: Vega-Lite turns a repeat into a concat of its cells, so its grid
 * takes the child's place as a nested concat's does.
 *
 * @param rows - The repeat's panels, row by row, or `null` when it has none to read
 * @returns The grid they make, or `null`
 */
function repeatGrid(rows: MaidrSubplot[][] | null): PanelGrid | null {
  if (!rows)
    return null;
  return {
    panels: rows.flatMap((cells, row) => cells.map((subplot, col) => ({ subplot, row, col }))),
    rows: rows.length,
    cols: rows.reduce((most, cells) => Math.max(most, cells.length), 0),
  };
}

/** What a concat's children are named after (see `names.ts`). */
interface ConcatNames {
  /** The concat's compiled name, then those of the views around it. */
  scopes: readonly string[];
  /** The chart's config, which can lay points or a line over a mark. */
  config: VegaLiteSpec['config'];
}

/**
 * Convert one chart of a concat to its panel.
 *
 * @param childSpec - The chart: a single view or a layered one
 * @param path - The child indices leading to it
 * @param names - What it is named: its compiled name, the one its concat
 * gives it, and what that is named after
 * @param names.child - Its compiled name
 * @param names.given - The name its concat gives it
 * @param view - The compiled view, when bound
 * @param domOrder - A caller-supplied DOM order for segmented layers
 * @param counter - The running layer count Vega numbers datasets by
 * @param counter.layer - Its current value
 * @param transform - The transforms of the concats above it, outermost first
 * @returns A grid of the one panel, or `null` when it has no layer to read
 */
function concatPanel(
  childSpec: VegaLiteSpec,
  path: number[],
  names: ConcatNames & { child: string; given: string },
  view: VegaView | undefined,
  domOrder: 'series-major' | 'subject-major' | undefined,
  counter: { layer: number },
  transform?: VegaLiteTransform[],
): PanelGrid | null {
  const { child, given } = names;
  const id = path.join('_');
  // Each concat child compiles to a per-cell Vega scope group
  // (`concat_<i>_group`) wrapping the panel's background path. Pointing
  // the subplot selector at that background gives MAIDR core a real
  // per-panel element to measure, which is what lets it compute the
  // visual panel order (and vertical arrow direction) for multi-row
  // vconcat / wrapped-concat grids — Vega SVGs carry no `axes_*` ids.
  // A single view drawn with a path overlay is drawn as a layer of it,
  // named as the concat names the child, its path keeping the child's own
  // name (`drawsPathOverlay`), so its group is the layer's.
  const group = !childSpec.layer && drawsPathOverlay(childSpec, names.config) ? given : child;
  const selector = `g.mark-group.role-scope.${compiledName(group, 'group')} > g > path.background`;
  // Each child is drawn with its own title above it, and the first layer's
  // title is the panel's name in MAIDR's subplot announcements, as a facet
  // or repeat panel names its cell there. Left unread, the gallery's
  // 'Test Scores' and 'Product Ratings' were announced as 'Subplot 1 of 2'
  // and 'Subplot 2 of 2' alone. A title the layer declares for itself
  // (`usermeta.maidr.title`) is the author's and stays.
  const panelTitle = drawnTitle(childSpec);
  let layers: MaidrLayer[];
  if (childSpec.layer) {
    // Vega names this child's mark groups `concat_<i>_layer_<j>_marks`
    // (local layer index `j`, not the global data index), so name the
    // layers after the child while keeping the running layer count for the
    // data lookup, which follows Vega's sequential dataset numbering.
    // The layers read the rows every transform above them made: the
    // concats', then the child's own. A window ranking the rows on the
    // child or on a concat above it is what makes its line a bump chart.
    const layerSpecs = inheritData(childSpec.layer, childSpec.data);
    const first = counter.layer;
    layers = convertLayers(
      layerSpecs,
      { encoding: childSpec.encoding, transform: [...(transform ?? []), ...(childSpec.transform ?? [])] },
      view,
      domOrder,
      { view: child, scopes: [child, ...names.scopes], composite: 'concat', path: [], dataIndexOf: j => first + j },
    ).map(({ layer }) => {
      // An ID that encodes both the concat path and the layer's path within
      // the child, so no two panels' layers share one.
      layer.id = `${id}_${layer.id}`;
      return layer;
    });
    counter.layer += layerSpecs.length;
  } else {
    // A single-view concat child renders under `concat_<i>_marks` (or the
    // sugar-expanded `concat_<i>_layer_0_marks`).
    const layer = convertLayerSpec(
      childSpec,
      counter.layer,
      view,
      undefined,
      false,
      domOrder,
      { view: child, scopes: unitScopes(child, given, names.scopes), composite: 'concat' },
      undefined,
      transform,
    );
    if (layer)
      layer.id = `${id}_0`;
    counter.layer++;
    layers = layer ? [layer] : [];
  }
  // A subplot with zero layers inside a grid crashes MAIDR core's Subplot
  // model on focus, so the caller collapses the whole chart instead.
  if (layers.length === 0)
    return null;
  if (panelTitle && layers[0].title === undefined)
    layers[0].title = panelTitle;
  return { panels: [{ subplot: { layers, selector }, row: 0, col: 0 }], rows: 1, cols: 1 };
}

function buildConcatMaidr(
  id: string,
  title: string,
  subtitle: string | undefined,
  caption: string | undefined,
  specs: VegaLiteSpec[],
  direction: ConcatDirection,
  view: VegaView | undefined,
  domOrder: 'series-major' | 'subject-major' | undefined,
  columns: number | undefined,
  transform: VegaLiteTransform[] | undefined,
  name: string,
  config: VegaLiteSpec['config'],
): Maidr {
  const grid = placeConcatPanels(specs, direction, columns, [], { scopes: [name], config }, view, domOrder, { layer: 0 }, transform);

  // A subplot with zero layers inside a grid crashes MAIDR core's Subplot
  // model on focus; collapse to the same single empty figure other
  // unsupported specs produce (bindVegaLite skips mounting that shape).
  if (!grid) {
    console.warn('[maidr/vegalite] Concat spec contains a child with an unsupported mark type.');
    return buildMaidr(id, title, subtitle, caption, [[{ layers: [] }]]);
  }

  // vconcat produces one subplot per row (column layout), hconcat all
  // subplots in a single row, and a wrapping `concat` rows of `columns`
  // panels; a nested concat's panels take their places in those rows.
  const subplots: MaidrSubplot[][] = Array.from({ length: grid.rows }, () => []);
  for (const panel of [...grid.panels].sort((a, b) => a.row - b.row || a.col - b.col))
    subplots[panel.row].push(panel.subplot);

  return buildMaidr(id, title, subtitle, caption, subplots.filter(row => row.length > 0));
}

// ---------------------------------------------------------------------------
// Faceted views (facet operator / encoding shorthand / wrapped facet)
// ---------------------------------------------------------------------------

/** One facet panel: dataset row filters plus the announced panel title. */
interface FacetCellDef {
  filters: Array<[field: string, key: string]>;
  title: string;
}

/**
 * The facet values in the order Vega actually laid the panels out.
 *
 * Neither obvious source answers this. The `row_domain` dataset is an
 * un-ordered `aggregate` over the rows, so it reports first-seen order —
 * and Vega then *sorts* the cells before laying them out, ascending by
 * default and by whatever `sort` the channel declares otherwise. A facet
 * over `["Jan", "Apr", "Jul"]` renders as Apr, Jan, Jul, so pairing curves
 * with elements by `row_domain` order lights the wrong ridge for two of
 * the three.
 *
 * The `cell` dataset is the group mark's own items, which *are* the
 * rendered panels: verified against vega 6.3.1 for the default sort, an
 * explicit sort array and `sort: "descending"`, matching the scenegraph
 * exactly in all three.
 *
 * @param view - The compiled view, when one was supplied
 * @param field - The facet field naming each panel
 * @param cellGroup - The compiled name of the group whose items are the
 * panels: `cell`, after the facet's own name where it declares one
 * @returns The panel keys in render order, or `undefined` when the view
 * cannot answer — in which case the caller falls back to a sorted domain,
 * which is what Vega's default lays out anyway
 */
function resolveFacetCellKeys(
  view: VegaView | undefined,
  field: string,
  cellGroup: string,
): string[] | undefined {
  if (!view)
    return undefined;
  let items: unknown;
  try {
    items = view.data(cellGroup);
  } catch {
    return undefined;
  }
  if (!Array.isArray(items) || items.length === 0)
    return undefined;

  const keys: string[] = [];
  for (const item of items) {
    const datum = (item as { datum?: unknown })?.datum;
    if (typeof datum !== 'object' || datum === null
      || !(field in (datum as Record<string, unknown>))) {
      return undefined;
    }
    // A row-by-column facet draws a cell per pair, so each value of one of
    // its fields is drawn in several cells, and is kept where first drawn.
    const key = String((datum as Record<string, unknown>)[field]);
    if (!keys.includes(key))
      keys.push(key);
  }
  return keys;
}

/**
 * Convert a row-faceted density plot into the one ridgeline layer it draws.
 *
 * A ridgeline (joy plot) is authored as a facet, because Vega-Lite has no
 * other way to offset the curves down the page — the gallery's own
 * "Faceted Density Plot" is one, with `bounds: "flush"` and zero spacing
 * turning the panels into a stack of ridges. Taken at face value that is a
 * grid of N independent AREA subplots, and a reader has to leave one panel
 * and enter the next to compare two curves, which is the comparison the
 * chart exists to make.
 *
 * So the facet is read as what it draws: one layer, one curve per group,
 * every group on one density scale.
 *
 * The conditions are deliberately narrow, and each of them is a place where
 * a wrong reading would be worse than the panelled one:
 *
 *   - **Rows only.** Columns of ridges are not offset curves, and a
 *     row x column grid is a small-multiples chart whatever the mark.
 *   - **A bare `area` child.** A layered child (an area under its own
 *     outline, say) draws more elements per cell than there are groups,
 *     and the highlight would land on whichever the selector reached first.
 *   - **A `density` transform grouped by the facet field.** Without it the
 *     panels are not curves of one distribution, and `y` is a magnitude
 *     rather than an estimate.
 *   - **Two groups or more.** One ridge is a density plot, which the facet
 *     path already reads correctly.
 *
 * Anything else falls through to {@link buildFacetMaidr} unchanged.
 *
 * @param spec - The faceted spec
 * @param descriptor - Its normalised facet description
 * @param view - The compiled view, when one was supplied
 * @returns The ridgeline layer, or `null` when this is some other facet
 */
/** What a facet's views are compiled as (see `names.ts`). */
interface FacetNames {
  /** The facet's own name, as the top level's. */
  facet: string;
  /** Its panels' template's: its `child`, unless the template declares one. */
  child: string;
  /** The group whose items are its panels: its `cell`. */
  cellGroup: string;
}

/**
 * What a facet's views are compiled as.
 *
 * @param spec - The faceted spec
 * @param descriptor - Its normalised facet description
 * @returns The compiled names
 */
function facetNames(spec: VegaLiteSpec, descriptor: FacetDescriptor): FacetNames {
  const facet = viewName(spec, '', '');
  return { facet, child: viewName(descriptor.childSpec, facet, 'child'), cellGroup: compiledName(facet, 'cell') };
}

function convertRidgelineLayer(
  spec: VegaLiteSpec,
  descriptor: FacetDescriptor,
  view?: VegaView,
): MaidrLayer | null {
  const groupField = descriptor.rowChannel?.field;
  if (!groupField || descriptor.columnChannel || descriptor.wrapChannel)
    return null;

  const childSpec = descriptor.childSpec;
  if (getMarkType(childSpec) !== 'area')
    return null;

  // The transform sits on whichever spec the author put it on: the unit
  // spec in the `encoding.row` shorthand, the panel template under a
  // `facet` operator, or the operator's own parent.
  const density = findDensityTransform(childSpec.transform)
    ?? findDensityTransform(spec.transform);
  if (!density || !density.groupby.includes(groupField))
    return null;

  // Which axis the estimate rides. Drawn the usual way the value runs
  // along x and the density up y, but a ridgeline turned on its side is
  // the same chart and the same payload.
  const encoding = childSpec.encoding ?? {};
  const alongX = encoding.y?.field === density.densityColumn;
  const valueChannel = alongX ? encoding.x : encoding.y;
  const densityChannel = alongX ? encoding.y : encoding.x;
  if (densityChannel?.field !== density.densityColumn
    || valueChannel?.field !== density.valueColumn) {
    return null;
  }

  const specForData = childSpec.data != null ? childSpec : { ...childSpec, data: spec.data };
  const rows = resolveData(
    specForData,
    0,
    view,
    undefined,
    [groupField, density.valueColumn, density.densityColumn],
  );

  // The rendered cell order, top first -- the order Vega lays the cells out
  // in, and so the order their elements come in. `resolveDomainKeys`
  // without a dataset name sorts the distinct values, which is what Vega's
  // default facet sort lays out; see `resolveFacetCellKeys` for why the
  // `row_domain` dataset is the wrong answer here.
  const names = facetNames(spec, descriptor);
  // A ridge for each month or day is named as that date, written with the
  // fields its time unit keeps, and not as the instant Vega carries it as.
  const rowDates = temporalFormat(descriptor.rowChannel);
  const written = rowDates === undefined ? undefined : new Intl.DateTimeFormat('en-US', rowDates.dateOptions);
  const ridgeName = (key: string, value: unknown): string => {
    const instant = parsedInstant(value);
    return written === undefined || instant === null ? key : written.format(instant);
  };
  const drawn = (resolveFacetCellKeys(view, groupField, names.cellGroup)
    ?? resolveDomainKeys(groupField, rows, view))
    .map((key, cell) => ({
      cell,
      points: rows
        .filter(row => String(row[groupField]) === key)
        .map((row): ViolinKdePoint => ({
          x: ridgeName(key, row[groupField]),
          y: Number(row[density.valueColumn] ?? 0),
          density: Number(row[density.densityColumn] ?? 0),
        })),
    }))
    // A domain value the data never fills renders no cell at all, so it
    // has no element for the pairing and no samples to navigate.
    .filter(group => group.points.length > 0);
  if (drawn.length < 2)
    return null;

  // `RidgelineTrace` reads its first group as the lowest ridge -- Up steps to
  // the next one listed, as the core example lists its cohorts bottom up --
  // so the groups are listed bottom first, each paired with its own cell,
  // which Vega draws as the cell group's n-th child, top first. Listed top
  // first, Up moved down the page and Down up it.
  const groups = [...drawn].reverse();
  const area = buildSelector('area', markViews(childSpec, names.child).map(unit => compiledName(unit, 'marks')));
  const selectors = groups.map(group =>
    scopeSelector(area, `g.mark-group.role-scope.${names.cellGroup} > g:nth-child(${group.cell + 1})`));

  return {
    id: '0',
    type: TraceType.RIDGELINE,
    // Vega draws each cell's area as a single `<path>` under the shared
    // `child_marks` class, one element per group, which is what
    // `RidgelineTrace` pairs its curves with -- in the order of this list.
    // No `data-maidr-cell` scoping: this layer is the whole chart rather
    // than one panel of it.
    selectors,
    // `RidgelineTrace` reads `x` as the value axis and `z` as the name of
    // the dimension the groups vary along; the density is announced
    // against the latter.
    // The row channel names the ridges and places nothing along `y`, where
    // the points carry the density: a date format there would be read over
    // the density, so the ridges are named in dates above instead.
    axes: {
      x: getAxisConfig(valueChannel),
      y: withoutDateFormat(getAxisConfig(descriptor.rowChannel)),
      z: withoutDateFormat(getAxisConfig(descriptor.rowChannel)),
    },
    data: groups.map(group => group.points),
  };
}

/**
 * Resolve the raw source dataset (pre-transform rows carrying the facet
 * fields). Used when the layer's own dataset resolution lands on a table
 * that lost the facet fields.
 */
function resolveSourceRows(
  spec: VegaLiteSpec,
  view?: VegaView,
): Record<string, unknown>[] {
  if (view) {
    try {
      const rows = view.data('source_0');
      if (Array.isArray(rows) && rows.length > 0)
        return rows;
    } catch {
      // No source dataset — fall through to inline data.
    }
  }
  const data = spec.data as { values?: Record<string, unknown>[] } | undefined;
  if (data && typeof data === 'object' && Array.isArray(data.values))
    return data.values;
  return [];
}

/**
 * Resolve one dataset per layer for a **faceted** layered spec, by taking
 * the compiled `data_<N>` pipelines in ascending order.
 *
 * Faceted specs cannot use the exact `layer_<N>_marks` lookup that
 * {@link resolveMarkItemData} gives non-faceted ones: Vega nests a facet's
 * marks inside the per-cell group, so `child_layer_<N>_marks` is not a
 * top-level dataset and `view.data()` rejects it. What Vega does expose at
 * the top level is one fully-computed pipeline per layer, spanning every
 * cell — precisely the pre-filter rows the caller slices per cell.
 *
 * Name guessing cannot pick those apart. An Altair `transform_density` +
 * `alt.layer(...)` chart wrapped in a facet compiles to `data_2` / `data_3`
 * with no `data_0` or `data_1` at top level, so every layer resolves to
 * `data_2` and each series draws the first layer's curve.
 *
 * Deliberately fails closed: it returns rows only when the number of
 * plausible pipelines matches the number of layers exactly. Any other
 * count means the mapping is ambiguous — layers sharing one dataset, or an
 * intermediate pipeline being counted — and the caller keeps its existing
 * behaviour rather than acting on a guess.
 *
 * **The ascending-order rule is empirical, not a documented Vega-Lite
 * contract.** It is validated against vega 6.3.1 / vega-lite 6.4.x with
 * two-layer facets, including one whose layers transform asymmetrically
 * (`facetedAsymmetricLayers.ts`) — the shape that makes a *repeat* spec
 * number its layers in reverse (`repeatLayeredLine.ts`), which is why the
 * rule is not extended there. A three-layer facet was measured too
 * (`facetedThreeLayers.ts`) and falls back rather than mapping: only two
 * of its layers keep a pipeline spanning every cell, so the coverage check
 * rejects the third and the count no longer matches.
 *
 * Still unverified: a facet where three or more layers *all* keep
 * full-coverage pipelines, and future compiler versions. The guards keep a
 * changed numbering scheme falling back rather than misbehaving, but they
 * cannot catch a reordering that preserves both the count and the
 * coverage. Re-check against the fixtures before relying on this more
 * widely.
 *
 * @returns One row array per layer, or `undefined` when no unambiguous
 * mapping exists.
 */
/**
 * True when `rows` contain every facet value the chart renders.
 *
 * @param rows - The candidate dataset's rows.
 * @param expected - Facet field to the full set of its values.
 */
function coversEveryFacetValue(
  rows: Record<string, unknown>[],
  expected: Map<string, Set<string>>,
): boolean {
  for (const [field, values] of expected) {
    const present = new Set<string>();
    for (const row of rows)
      present.add(String(row[field]));
    for (const value of values) {
      if (!present.has(value))
        return false;
    }
  }
  return true;
}

function resolveFacetLayerDatasets(
  view: VegaView | undefined,
  layerCount: number,
  facetFields: string[],
  sourceRows: Record<string, unknown>[],
  facet: string,
): Record<string, unknown>[][] | undefined {
  if (!view || layerCount < 2 || facetFields.length === 0)
    return undefined;

  // Every facet value the chart will render. Vega registers these in its
  // compiled domain datasets, which is more reliable than the source rows
  // (an Altair spec names its data, so `source_0` often does not exist).
  const expected = new Map<string, Set<string>>();
  for (const field of facetFields) {
    const values = new Set<string>();
    for (const domain of ['column_domain', 'row_domain', 'facet_domain']) {
      const rows = readViewDataset(view, compiledName(facet, domain));
      if (!rows || !(field in rows[0]))
        continue;
      for (const row of rows)
        values.add(String(row[field]));
    }
    if (values.size === 0) {
      for (const row of sourceRows) {
        if (field in row)
          values.add(String(row[field]));
      }
    }
    // Without a known domain there is nothing to check coverage against,
    // and an unchecked mapping is exactly what this guard exists to stop.
    if (values.size === 0)
      return undefined;
    expected.set(field, values);
  }

  const candidates: { index: number; rows: Record<string, unknown>[] }[] = [];
  for (const name of getViewDatasetNames(view)) {
    const match = /^data_(\d+)$/.exec(name);
    if (!match || isInternalDatasetName(name))
      continue;
    const rows = readViewDataset(view, name);
    if (!rows)
      continue;
    const first = rows[0];
    if (typeof first !== 'object' || first === null || isSceneGraphRow(first))
      continue;
    // Facet fields are always groupby keys, so a pipeline that lost them
    // is an intermediate stage rather than a layer's rendered data.
    if (!facetFields.every(field => field in first))
      continue;
    // And it must span every facet value, because the caller slices it per
    // cell. Vega also leaves *cell-scoped* datasets registered under
    // `data_<N>` names — a layer that reads the faceted source directly
    // never gets a pre-facet pipeline of its own, and the leftovers hold
    // one cell's rows each. Those pass the field check and can even match
    // the layer count exactly, so without this the mapping would hand each
    // layer a single panel's data and blank out every other panel.
    if (!coversEveryFacetValue(rows, expected))
      continue;
    candidates.push({ index: Number(match[1]), rows });
  }

  if (candidates.length !== layerCount)
    return undefined;
  return candidates.sort((a, b) => a.index - b.index).map(c => c.rows);
}

/**
 * A facet panel's name: the value it shows, under the title the facet's
 * header gives the field it splits by.
 *
 * Vega-Lite titles the header with the channel's `header.title` or its
 * `title`, falling back to the field only when neither is written, and draws
 * no title at all for one written `null`. Read by the field alone, the
 * barley example's panels, drawn under "Site", were announced as
 * "site: Crookston", and a field such as `loc_id` would have been read out
 * as written. A title of several lines is read with its lines joined by a
 * space.
 *
 * @param channel - The facet channel
 * @param field - The field it splits by
 * @param value - The panel's value of it
 * @param carried - The value as the rows carry it, before it was written as text
 * @returns The panel's name
 */
function panelName(channel: VegaLiteChannelDef | undefined, field: string, value: string, carried: unknown = value): string {
  const header = (channel as { header?: { title?: unknown } | null } | undefined)?.header;
  const written = header?.title !== undefined ? header.title : (channel as { title?: unknown } | undefined)?.title;
  const name = panelValueName(channel, value, carried);
  if (written === null)
    return name;
  return `${titleText(written) || field}: ${name}`;
}

/** A date a facet's header writes with no time unit to say which fields: "Jan 09, 2024". */
const PANEL_DAY: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: '2-digit' };

/**
 * A facet panel's value as its header writes it.
 *
 * A facet over a date or a time unit is split by the instant, which the
 * rows carry as Vega does: epoch milliseconds, or a `Date`, once a view has
 * parsed them, and the text the spec wrote without one. Read as they were,
 * the panels were "date: 1704844800000" under headers reading "Jan" (#1855).
 * The instant is written with the fields its time unit keeps ("January"),
 * or as a day ("Jan 09, 2024"), in the zone the header is drawn in: the
 * reader's own, or UTC under a `utc` unit or scale. Text is parsed as Vega
 * parses it, so a year written as `"2024"` is that year and not 2024
 * milliseconds after 1970; text the instant cannot be read from is written
 * as it is.
 *
 * @param channel - The facet channel
 * @param value - The panel's value of its field, as text
 * @param carried - The value as the rows carry it
 * @returns The value as the panel is named by it
 */
function panelValueName(channel: VegaLiteChannelDef | undefined, value: string, carried: unknown): string {
  const format = temporalFormat(channel);
  if (format === undefined)
    return value;
  const time = carried instanceof Date
    ? carried.getTime()
    : typeof carried === 'number' ? carried : Date.parse(String(carried));
  if (!Number.isFinite(time))
    return value;
  const options = format.dateOptions ?? {};
  const fields = Object.keys(options).some(option => option !== 'timeZone') ? options : { ...PANEL_DAY, ...options };
  return new Intl.DateTimeFormat('en-US', fields).format(time);
}

/**
 * Build a multi-subplot Maidr for a faceted spec.
 *
 * Grid construction: row facet values become grid rows and column facet
 * values become grid columns, in Vega's layout order (the compiled
 * `row_domain` / `column_domain` / `facet_domain` datasets when a view is
 * available, ascending value order otherwise). Wrapped facets chunk the
 * single facet field's values into rows of `columns` panels. Cross facets
 * are sparse: Vega only renders a cell for (row, column) combinations
 * present in the data, so the grid emits exactly those combinations
 * (rows may be ragged), keeping the subplot order aligned with the
 * rendered cell order.
 *
 * Every panel's layers are converted from the shared child spec with the
 * resolved dataset pre-filtered down to that panel's facet value(s), and
 * the panel's first layer title carries the facet value (e.g. `site: A`)
 * — MAIDR core uses that as the panel display name in subplot summaries.
 *
 * Selectors are scoped per panel with a `data-maidr-cell` attribute that
 * `stampFacetCells` (see `facets.ts`) writes onto each rendered cell at
 * bind time, because all facet cells share identical Vega mark classes.
 */
function buildFacetMaidr(
  id: string,
  title: string,
  subtitle: string | undefined,
  caption: string | undefined,
  spec: VegaLiteSpec,
  descriptor: FacetDescriptor,
  view?: VegaView,
  domOrder?: 'series-major' | 'subject-major',
): Maidr {
  const childSpec = descriptor.childSpec;
  // With the `facet` operator the child is a separate spec node that
  // `vegaLiteToMaidr` never inspects, so a declaration misplaced on a
  // layered child is caught here. The `encoding.row`/`column` shorthand is
  // deliberately excluded: there the child is the entry spec with the facet
  // channels stripped, carrying the same declaration object, and it was
  // already checked once — warning again would print the same line twice.
  if (spec.facet != null && spec.spec != null) {
    warnCompositeDeclaration(spec.spec);
  }
  const isLayered = childSpec.layer != null && childSpec.layer.length > 0;
  const names = facetNames(spec, descriptor);
  // Both branches, not only the layered one: a facet's single child is
  // itself the spec whose data sits on the enclosing `spec`, so wrapping
  // only `childSpec.layer` left the unlayered case with none -- measured,
  // panel enumeration then saw one cell where the chart has three.
  const layerSpecs = inheritData(
    isLayered ? childSpec.layer! : [childSpec],
    childSpec.data ?? spec.data,
  );
  const facetFields = [
    descriptor.rowChannel?.field,
    descriptor.columnChannel?.field,
    descriptor.wrapChannel?.field,
  ].filter((field): field is string => field != null);

  // Resolve each layer's full dataset once; cells filter it below. When a
  // layer's dataset resolution lands on a table without the facet fields
  // (they are always groupby keys, so this signals a wrong dataset), fall
  // back to the raw source rows.
  // Prefer an unambiguous per-layer mapping over name guessing, which
  // collapses every layer of a faceted layered spec onto one dataset.
  const perLayerDatasets = resolveFacetLayerDatasets(
    view,
    layerSpecs.length,
    facetFields,
    resolveSourceRows(spec, view),
    names.facet,
  );
  const layerRows = layerSpecs.map((layerSpec, j) => {
    if (perLayerDatasets)
      return perLayerDatasets[j];
    let rows = resolveData(layerSpec, j, view);
    if (rows.length > 0 && !facetFields.every(field => field in rows[0])) {
      const source = resolveSourceRows(spec, view);
      if (source.length > 0 && facetFields.every(field => field in source[0])) {
        rows = source;
      }
    }
    return rows;
  });
  // Union across ALL layers: a sparse layer declared first (e.g. an
  // annotation layer covering a subset of facet values) must not hide
  // panels that a fuller layer's data would produce.
  // Without a view the rows are the spec's own, before the facet's filter:
  // the panels are the values of the rows it keeps, as Vega draws them
  // (#1863). A filter that cannot be applied leaves them all.
  const facetFilter = view || spec.facet == null || spec.spec == null
    ? undefined
    : rowFilter(spec.transform, childSpec.encoding ?? {});
  const allRows = layerRows.flat().filter(row => !facetFilter || facetFilter(row));
  // A panel's value as the rows carry it, for its name: its key is text.
  const carriedValue = (field: string, key: string): unknown =>
    allRows.find(row => String(row[field]) === key)?.[field] ?? key;

  // Build the grid of cell definitions in visual reading order.
  const grid: FacetCellDef[][] = [];
  if (descriptor.wrapChannel?.field) {
    const field = descriptor.wrapChannel.field;
    const keys = resolveFacetCellKeys(view, field, names.cellGroup)
      ?? resolveDomainKeys(field, allRows, view, compiledName(names.facet, 'facet_domain'));
    const cells = keys.map(key => ({
      filters: [[field, key]] as FacetCellDef['filters'],
      title: panelName(descriptor.wrapChannel, field, key, carriedValue(field, key)),
    }));
    grid.push(...chunkIntoRows(cells, descriptor.columns));
  } else {
    const rowField = descriptor.rowChannel?.field;
    const colField = descriptor.columnChannel?.field;
    // In the order the cells are drawn, which the domain datasets do not
    // hold: they list the values in the order the rows first name them,
    // whatever the facet's sort, and Vega sorts the cells as it lays them
    // out. Read from those, a facet of rows naming 10 before 9 named its
    // first panel "g: 10" and outlined the cell drawn first, panel 9's (#1852).
    // Where the cells do not hold the field (a facet over a time unit holds
    // `month_date`), the domain's order stands, and `stampFacetCells` pairs
    // the cells by place, as it did before.
    const rowKeys: (string | null)[] = rowField
      ? resolveFacetCellKeys(view, rowField, names.cellGroup)
      ?? resolveDomainKeys(rowField, allRows, view, compiledName(names.facet, 'row_domain'))
      : [null];
    const colKeys: (string | null)[] = colField
      ? resolveFacetCellKeys(view, colField, names.cellGroup)
      ?? resolveDomainKeys(colField, allRows, view, compiledName(names.facet, 'column_domain'))
      : [null];

    // Cross facets are sparse: Vega only renders cells for (row, column)
    // combinations present in the data. The combo key is joined with NUL
    // (which cannot appear in field values) - a bare space would make
    // row="East Coast"/col="City" collide with row="East"/col="Coast City".
    const comboKey = (rowValue: unknown, colValue: unknown): string =>
      `${String(rowValue)}\u0000${String(colValue)}`;
    const combos = new Set<string>();
    if (rowField && colField) {
      for (const row of allRows) {
        combos.add(comboKey(row[rowField], row[colField]));
      }
    }

    for (const rowKey of rowKeys) {
      const cellsInRow: FacetCellDef[] = [];
      for (const colKey of colKeys) {
        if (rowField && colField && !combos.has(comboKey(rowKey, colKey))) {
          continue;
        }
        const filters: FacetCellDef['filters'] = [];
        const titleParts: string[] = [];
        if (rowField && rowKey !== null) {
          filters.push([rowField, rowKey]);
          titleParts.push(panelName(descriptor.rowChannel, rowField, rowKey, carriedValue(rowField, rowKey)));
        }
        if (colField && colKey !== null) {
          filters.push([colField, colKey]);
          titleParts.push(panelName(descriptor.columnChannel, colField, colKey, carriedValue(colField, colKey)));
        }
        cellsInRow.push({ filters, title: titleParts.join(', ') });
      }
      if (cellsInRow.length > 0) {
        grid.push(cellsInRow);
      }
    }
  }

  if (grid.length === 0) {
    console.warn('[maidr/vegalite] Faceted spec produced no panels (empty data?).');
    return buildMaidr(id, title, subtitle, caption, [[{ layers: [] }]]);
  }

  const parentEncoding = isLayered ? childSpec.encoding : undefined;
  // The transforms that run before a layer's own: the facet operator's,
  // above the panels, then a layered child's, which every layer of it reads.
  // The encoding shorthand's child is the unit spec itself, whose transforms
  // it reads as its own.
  const outerTransform = spec.facet != null && spec.spec != null ? spec.transform : undefined;
  const parentTransform = isLayered
    ? [...(outerTransform ?? []), ...(childSpec.transform ?? [])]
    : outerTransform;
  const subplots: MaidrSubplot[][] = [];
  let flatIndex = 0;
  let hasEmptyPanel = false;
  for (let r = 0; r < grid.length; r++) {
    const subplotRow: MaidrSubplot[] = [];
    for (let c = 0; c < grid[r].length; c++) {
      const cell = grid[r][c];
      const scope = facetCellScope(facetCellAttrValue(id, r, c));
      // Each layer is read from this panel's rows of its dataset; a layer
      // whose rows don't cover this facet value (e.g. an annotation layer
      // with its own dataset covering only some cells) has none here and is
      // left out, since a zero-point trace crashes MAIDR core's state
      // getters the moment the user PageUp/PageDown's onto it.
      const cellRows = (j: number): Record<string, unknown>[] => layerRows[j].filter(row =>
        cell.filters.every(([field, key]) => String(row[field]) === key),
      );
      // The panel's template, drawn in this panel's cell.
      const place: LayerPlace = {
        view: names.child,
        scopes: [names.child, names.facet],
        composite: 'facet',
        path: [],
        cellScope: scope,
        cellFilters: cell.filters,
        cellGroup: names.cellGroup,
      };
      // A layer is read from the marks it draws inside this panel's cell,
      // which a filter of its own leaves with none in the panels it keeps out.
      // Its panel's share of its dataset, matched to it by the heuristics
      // above, is read where it draws no marks of its own name: a composite's
      // parts are named further down, and leave it none where they draw
      // nothing in the panel.
      const panelRows = (j: number): Record<string, unknown>[] => {
        const unit = isLayered ? layerName(layerSpecs, j, place) : names.child;
        const drawn = view ? panelMarkRows(view, unit, cell.filters, names.cellGroup) : undefined;
        const encoding = { ...parentEncoding, ...layerSpecs[j].encoding };
        return drawn && (drawn.length === 0 || rowsCarryFields(drawn, columnsReadAsIs(encoding)))
          ? drawn
          : cellRows(j);
      };
      const rawLayers = isLayered
        ? convertLayers(layerSpecs, { encoding: parentEncoding, transform: parentTransform }, view, domOrder, {
            ...place,
            rowsOf: panelRows,
          })
        : layerSpecs.flatMap((layerSpec, j): ConvertedLayer[] => {
            const rows = panelRows(j);
            if (rows.length === 0)
              return [];
            const layer = convertLayerSpec(
              layerSpec,
              j,
              view,
              parentEncoding,
              isLayered,
              domOrder,
              {
                view: names.child,
                scopes: unitScopes(names.child, compiledName(names.facet, 'child'), [names.facet]),
                composite: 'facet',
                cellScope: scope,
                cellFilters: cell.filters,
                cellGroup: names.cellGroup,
              },
              rows,
              parentTransform,
            );
            return layer ? [{ layer, spec: layerSpec }] : [];
          });
      const layers = coalesceSiblingLineLayers(rawLayers, parentEncoding);
      layers.forEach((layer, j) => {
        layer.id = `${flatIndex}_${j}`;
      });
      if (layers.length === 0) {
        hasEmptyPanel = true;
      } else {
        // The FIRST layer's title is the panel display name in MAIDR's
        // subplot summaries — announce the facet value(s) there.
        layers[0].title = cell.title;
      }
      subplotRow.push({ layers, selector: `${scope} > path.background` });
      flatIndex++;
    }
    subplots.push(subplotRow);
  }

  // A panel with zero layers crashes MAIDR core's Subplot model; fall back
  // to the same single empty figure other unsupported specs produce.
  if (hasEmptyPanel) {
    console.warn('[maidr/vegalite] Faceted spec uses an unsupported mark type.');
    return buildMaidr(id, title, subtitle, caption, [[{ layers: [] }]]);
  }

  if (!view)
    withoutPanelOutlines(subplots);
  const maidr = buildMaidr(id, title, subtitle, caption, subplots);
  recordFacetPanelValues(maidr, new Map(grid.flatMap((cells, r) =>
    cells.map((cell, c): [string, FacetPanelValues] => [facetCellAttrValue(id, r, c), cell.filters]))));
  return maidr;
}

/**
 * Take the selectors off a facet converted without a view, and say so once.
 *
 * Every panel's selectors are scoped to the cell `stampFacetCells` marks on
 * the drawn chart, which `embed()` and `bindVegaLite()` call and a spec
 * converted on its own has nothing to call, so they matched no element: the
 * panels were read and never outlined, and MAIDR warned for every layer
 * that its selectors resolved to nothing (#1831). Naming a cell by its place
 * instead needs the order Vega draws the panels in, which without a view is
 * not known: measured on vega-lite 6.5.0, Vega draws `B` before `a`, follows
 * a facet's `sort`, and draws an empty cell for each row and column of a
 * cross facet that holds no rows, none of which the converter's ascending
 * order follows. A selector naming the wrong cell would outline another
 * panel's points, so none is given.
 *
 * @param subplots - The facet's panels, whose selectors are removed
 */
function withoutPanelOutlines(subplots: MaidrSubplot[][]): void {
  let outlined = false;
  for (const subplot of subplots.flat()) {
    outlined ||= subplot.selector !== undefined;
    delete subplot.selector;
    for (const layer of subplot.layers) {
      outlined ||= layer.selectors !== undefined;
      delete layer.selectors;
      // Said once for the facet, below, not again for each grouped scatter.
      unplacedColourGroups.delete(layer);
    }
  }
  if (outlined) {
    console.warn(
      '[maidr/vegalite] A faceted spec converted without a view is read without an outline: which drawn '
      + 'cell is which panel is known only from the compiled view. embed() and bindVegaLite() outline it.',
    );
  }
}

// ---------------------------------------------------------------------------
// Repeated views (repeat operator)
// ---------------------------------------------------------------------------

/**
 * Build a multi-subplot Maidr for a `repeat` spec.
 *
 * The grid comes straight from the repeat definition: `repeat.row` fields
 * become grid rows and `repeat.column` fields become grid columns
 * (row-major); the wrapped array form (`repeat: [...]` + `columns`) is
 * chunked into rows. Each cell converts the shared child spec with its
 * `{repeat: ...}` field references substituted for that cell's fields.
 *
 * Unlike facets, repeat cells compile to per-cell Vega child views whose
 * mark classes are already unique *within one chart*
 * (`child__row_<rf>column_<cf>_marks` etc.), so selectors are class-scoped
 * and no bind-time stamping is needed. Cross-chart uniqueness (two charts
 * built from the same repeated fields compile to identical class names) is
 * handled at bind time, where `bindVegaLite` prefixes every selector with
 * the chart container's id.
 */
function buildRepeatMaidr(
  id: string,
  title: string,
  subtitle: string | undefined,
  caption: string | undefined,
  spec: VegaLiteSpec,
  descriptor: RepeatDescriptor,
  view?: VegaView,
  domOrder?: 'series-major' | 'subject-major',
): Maidr {
  // The concat a repeat is compiled to is named as the top level is.
  const subplots = repeatPanels(spec, descriptor, view, domOrder, { scopes: [viewName(spec, '', '')], counter: { layer: 0 }, ids: '' });
  return buildMaidr(id, title, subtitle, caption, subplots ?? [[{ layers: [] }]]);
}

/** Where a repeat is drawn: at the top level, or as a child of a concat. */
interface RepeatPlace {
  /**
   * The compiled name of the concat Vega-Lite turns the repeat into, which
   * owns the scales its cells share, then those of the views around it.
   */
  scopes: readonly string[];
  /**
   * The running layer count each layer's dataset is guessed by: Vega numbers
   * `data_<k>` datasets in sequence across the whole compiled spec, not per
   * repeated cell, nor per concat child.
   */
  counter: { layer: number };
  /** The transforms of the concats above the repeat, outermost first. */
  transform?: VegaLiteTransform[];
  /** What its layers' ids begin with, which keeps them apart from those of a concat's other children. */
  ids: string;
}

/**
 * Convert a `repeat` spec's cells to panels, row by row.
 *
 * @param spec - The repeat spec
 * @param descriptor - Its fields and the spec it repeats
 * @param view - The compiled view, when bound
 * @param domOrder - A caller-supplied DOM order for segmented layers
 * @param place - Where the repeat is drawn
 * @returns The panels, or `null`, with a warning, when a cell has no layer to
 * read or the repeat has no cell
 */
function repeatPanels(
  spec: VegaLiteSpec,
  descriptor: RepeatDescriptor,
  view: VegaView | undefined,
  domOrder: 'series-major' | 'subject-major' | undefined,
  place: RepeatPlace,
): MaidrSubplot[][] | null {
  const childSpec = descriptor.childSpec;
  // `describeRepeat` only answers for `spec.repeat` + `spec.spec`, so the
  // child is always a separate node the entry check never saw. Warn once
  // here, before the per-cell loop — a misplaced declaration is one mistake,
  // not one per repeated panel.
  warnCompositeDeclaration(childSpec);

  // Grid of per-cell field mappings in reading order.
  interface RepeatCellDef { mapping: RepeatCellMapping; title: string }
  let grid: RepeatCellDef[][];
  if (descriptor.wrapFields) {
    const cells = descriptor.wrapFields.map(field => ({
      mapping: { repeat: field },
      title: field,
    }));
    grid = chunkIntoRows(cells, descriptor.columns);
  } else {
    const rowFields: (string | undefined)[] = descriptor.rowFields ?? [undefined];
    const colFields: (string | undefined)[] = descriptor.columnFields ?? [undefined];
    grid = rowFields.map(rowField => colFields.map((colField) => {
      const mapping: RepeatCellMapping = {};
      if (rowField !== undefined) {
        mapping.row = rowField;
      }
      if (colField !== undefined) {
        mapping.column = colField;
      }
      const cellTitle = rowField !== undefined && colField !== undefined
        ? `${rowField} vs ${colField}`
        : rowField ?? colField ?? '';
      return { mapping, title: cellTitle };
    }));
  }

  if (grid.length === 0) {
    console.warn('[maidr/vegalite] Repeat spec produced no panels.');
    return null;
  }

  // The repeat's transforms run before every cell's, after those of the
  // concats above it.
  const repeatTransform = place.transform?.length
    ? [...place.transform, ...(spec.transform ?? [])]
    : spec.transform;
  let flatIndex = 0;
  let hasEmptyPanel = false;

  const subplots: MaidrSubplot[][] = grid.map(rowCells => rowCells.map((cell) => {
    const cellSpec = substituteRepeatFields(childSpec, cell.mapping);
    if (cellSpec.data == null) {
      cellSpec.data = spec.data;
    }
    // Vega-Lite turns the repeat into a concat of the cells, each named for
    // its fields (`repeatCellName`), whatever the repeated spec is named.
    const childName = repeatCellName(childSpec, cell.mapping);
    const isLayered = cellSpec.layer != null && cellSpec.layer.length > 0;
    const layerSpecs = inheritData(
      isLayered ? cellSpec.layer! : [cellSpec],
      cellSpec.data,
    );
    const parentEncoding = isLayered ? cellSpec.encoding : undefined;
    // A layered cell's transforms run before each of its layers'.
    const parentTransform = isLayered
      ? [...(repeatTransform ?? []), ...(cellSpec.transform ?? [])]
      : repeatTransform;

    const first = place.counter.layer;
    place.counter.layer += layerSpecs.length;
    const rawLayers = isLayered
      ? convertLayers(layerSpecs, { encoding: parentEncoding, transform: parentTransform }, view, domOrder, {
          view: childName,
          scopes: [childName, ...place.scopes],
          cell: childName,
          composite: 'repeat',
          path: [],
          dataIndexOf: j => first + j,
        })
      : layerSpecs.flatMap((layerSpec, j): ConvertedLayer[] => {
          const layer = convertLayerSpec(
            layerSpec,
            first + j,
            view,
            parentEncoding,
            isLayered,
            domOrder,
            { view: childName, scopes: [childName, ...place.scopes], composite: 'repeat', cell: childName },
            undefined,
            parentTransform,
          );
          return layer ? [{ layer, spec: layerSpec }] : [];
        });
    const layers = coalesceSiblingLineLayers(rawLayers, parentEncoding);
    layers.forEach((layer, j) => {
      layer.id = `${place.ids}${flatIndex}_${j}`;
    });
    if (layers.length === 0) {
      hasEmptyPanel = true;
    } else {
      layers[0].title = cell.title;
    }
    flatIndex++;
    return {
      layers,
      selector: `g.mark-group.role-scope.${compiledName(childName, 'group')} > g > path.background`,
    };
  }));

  if (hasEmptyPanel) {
    console.warn('[maidr/vegalite] Repeat spec uses an unsupported mark type.');
    return null;
  }

  return subplots;
}
