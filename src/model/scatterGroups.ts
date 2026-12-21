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

/** Yield only populated views, in the same order as their sounds. */
export function* categoryViews(
  layer: MaidrLayer,
  groups: ScatterGroups,
  source: ScatterTrace,
): Generator<{ layer: MaidrLayer; view: ScatterView }> {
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
        layer: { ...layer, name, selectors: undefined, data: indices.map(index => data[index]) },
        view: { levels: groups.levels, label: groups.label, source, indices },
      };
    }
  }
}
