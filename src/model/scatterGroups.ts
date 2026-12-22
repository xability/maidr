import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import type { ScatterGroups } from '@util/scatterGroup';
import type { ScatterTrace } from './scatter';
import { t } from '@util/i18n';
import { MAX_SCATTER_VIEWS } from '@util/scatterGroup';

export { scatterCategory, scatterGroups } from '@util/scatterGroup';

/** All views of a cloud use the same palette in legend order. */
export interface ScatterView {
  levels: readonly string[];
  label?: string;
  /** A generated view shares the original layer's marks and point IDs. */
  source?: ScatterTrace;
  indices?: readonly number[];
  /** An authored sibling has its own marks and indices, but shares the scales. */
  scaleSource?: ScatterTrace;
}

/** The name spoken on return to the whole cloud and used by its description tab. */
export function wholeCloud(layer: MaidrLayer, groups: ScatterGroups): MaidrLayer {
  if (groups.members.size < 2 || (layer.name?.trim() && layer.name.trim() !== 'All')) {
    return layer;
  }
  const name = groups.label ? t('model.scatterAllGroups', { label: groups.label }) : t('model.scatterAll');
  return { ...layer, name };
}

/** One category of a cloud and whether the reader keeps it. */
export interface ScatterLevel {
  name: string;
  included: boolean;
}

/** The categories the reader can choose from on the cloud they are on. */
export interface ScatterFilterState {
  /** What the categories are of, such as `Species`, when the chart says. */
  label?: string;
  levels: ScatterLevel[];
}

/**
 * The categories left out of one cloud, kept while its model is rebuilt.
 * Exclusions rather than inclusions, so a category that first appears in a
 * live update is shown.
 */
export interface ScatterExclusion {
  subplotRow: number;
  subplotCol: number;
  layerId: string;
  excluded: readonly string[];
}

/** Whether a reader can choose among the cloud's categories. */
export function isFilterable(groups: ScatterGroups): boolean {
  return groups.members.size > 1 && groups.members.size <= MAX_SCATTER_VIEWS;
}

/**
 * The cloud without the categories the reader left out: a view of the same
 * marks, as each category's own view is.
 */
export function filteredCloud(
  layer: MaidrLayer,
  groups: ScatterGroups,
  excluded: ReadonlySet<string>,
  source: ScatterTrace,
): { layer: MaidrLayer; view: ScatterView } {
  const included = groups.levels.filter(level => groups.members.has(level) && !excluded.has(level));
  // In data order, as the whole cloud is: points that tie on both axes keep
  // the order they are read in there.
  const indices = included.flatMap(level => groups.members.get(level) ?? []).sort((a, b) => a - b);
  const data = layer.data as ScatterPoint[];
  const { label } = groups;
  const counts = { count: included.length, total: groups.members.size };
  const kept = included.length === 1
    ? t('model.scatterCategory', { label: label ?? t('model.nounGroup'), category: included[0] })
    : label
      ? t('model.scatterSomeGroups', { ...counts, label })
      : t('model.scatterSome', counts);
  const authored = layer.name?.trim();
  return {
    layer: {
      ...layer,
      name: authored && authored !== 'All' ? `${authored} (${kept})` : kept,
      selectors: undefined,
      data: indices.map(index => data[index]),
    },
    view: { levels: groups.levels, label, source, indices },
  };
}

/** Yield only populated views, in the same order as their sounds. */
export function* categoryViews(
  layer: MaidrLayer,
  groups: ScatterGroups,
  source: ScatterTrace,
): Generator<{ category: string; layer: MaidrLayer; view: ScatterView }> {
  if (groups.members.size < 2 || layer.scatterGroups?.views === false) {
    return;
  }
  if (groups.members.size > MAX_SCATTER_VIEWS) {
    console.warn(`[maidr] Scatter "${layer.id}" has over ${MAX_SCATTER_VIEWS} categories. Reading all points together without additional category layers.`);
    return;
  }
  const data = layer.data as ScatterPoint[];
  const label = groups.label ?? t('model.nounGroup');
  for (const category of groups.levels) {
    const indices = groups.members.get(category);
    if (indices) {
      const name = t('model.scatterCategory', { label, category });
      yield {
        category,
        layer: { ...layer, name, selectors: undefined, data: indices.map(index => data[index]) },
        view: { levels: groups.levels, label: groups.label, source, indices },
      };
    }
  }
}
