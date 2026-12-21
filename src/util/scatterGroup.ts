import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { TraceType } from '@type/grammar';
import { t } from '@util/i18n';

/** Read up to this many coordinates and categories in the overview. */
export const SCATTER_INLINE_POINTS = 3;

/**
 * A legend value, never a rendered paint. Numeric-looking names such as
 * "01" are categories and must stay distinct from "1".
 */
export function legendText(value: unknown): string | undefined {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && !/^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|(?:rgba?|hsla?)\(.*\))$/i.test(name)
    ? name
    : undefined;
}

/** A category can accompany a numeric depth in a separate field. */
export function scatterGroup(point: ScatterPoint): string | undefined {
  return legendText(point?.zGroup) ?? legendText(point?.z);
}

/** Once a layer has a category scale, its unnamed observations need a place too. */
export function scatterCategory(point: ScatterPoint): string {
  return scatterGroup(point) ?? t('model.scatterMissingGroup');
}

export interface ScatterGroups {
  levels: readonly string[];
  label?: string;
  /** The producer's legend, before adding unlisted and missing categories. */
  declared: readonly string[];
  members: Map<string, number[]>;
}

/**
 * Collect source indices in data order, even for coincident marks. Keep
 * unobserved legend levels in the palette so an authored subset can play
 * the same sounds as the full cloud, but never make an empty layer for one.
 */
export function scatterGroups(layer: MaidrLayer, indexPoints = true): ScatterGroups | undefined {
  if (layer.type !== TraceType.SCATTER || !Array.isArray(layer.data)) {
    return undefined;
  }
  const data = layer.data as ScatterPoint[];
  const config = layer.scatterGroups;
  const levels = new Set<string>();
  if (Array.isArray(config?.levels)) {
    for (const value of config.levels) {
      const name = legendText(value);
      if (name) {
        levels.add(name);
      }
    }
  }
  if (!levels.size && !data.some(point => scatterGroup(point) !== undefined)) {
    return undefined;
  }

  const declared = [...levels];
  const members = new Map<string, number[]>();
  for (const [index, point] of data.entries()) {
    const category = scatterCategory(point);
    let indices = members.get(category);
    if (!indices) {
      indices = [];
      members.set(category, indices);
    }
    // The pre-focus description only needs the names, not a point index.
    if (indexPoints) {
      indices.push(index);
    }
  }
  const missing = t('model.scatterMissingGroup');
  for (const category of members.keys()) {
    if (category !== missing) {
      levels.add(category);
    }
  }
  if (members.has(missing)) {
    levels.add(missing);
  }

  // A numeric z axis names the measurement, e.g. mass, not its colour key.
  const label = legendText(config?.label)
    ?? (data.some(point => typeof point.z === 'number') ? undefined : legendText(layer.axes?.z?.label));
  return { levels: [...levels], declared, members, label };
}

/** Compare the declared legends, even if only All contains missing observations. */
export function sameLegend(subset: ScatterGroups, all: ScatterGroups): boolean {
  return all.members.size > 1 && subset.members.size === 1 && all.declared.length > 0
    && subset.label === all.label && subset.declared.length === all.declared.length
    && subset.declared.every((level, i) => level === all.declared[i])
    && [...subset.members.keys()].every(category => all.members.has(category));
}

/**
 * Each generated layer has a cursor and observers. A column of unique IDs
 * accidentally supplied as a legend must not create a trace per data point.
 * This limit affects only extra layers, never the data or the palette.
 */
export const MAX_SCATTER_VIEWS = 256;

/** Count the extra layers before focus, without building traces or bins. */
export function scatterViewCount(layer: MaidrLayer): number {
  if (layer?.type !== TraceType.SCATTER || layer.scatterGroups?.views === false || !Array.isArray(layer.data)) {
    return 0;
  }
  const categories = new Set<string>();
  let missing = false;
  for (const point of layer.data as ScatterPoint[]) {
    const category = scatterGroup(point);
    if (category === undefined) {
      missing = true;
    } else {
      categories.add(category);
    }
    if (categories.size > MAX_SCATTER_VIEWS) {
      return 0;
    }
  }
  if (missing) {
    categories.add(t('model.scatterMissingGroup'));
  }
  return categories.size > 1 && categories.size <= MAX_SCATTER_VIEWS ? categories.size : 0;
}

/** Count generated layers and detect producer-supplied All and category views. */
export function scatterNavigation(layers: MaidrLayer[]): { layerCount: number; hasScatterGroups: boolean } {
  if (!Array.isArray(layers)) {
    return { layerCount: 0, hasScatterGroups: false };
  }
  let layerCount = layers.length;
  let hasScatterGroups = false;
  let previous: ScatterGroups | undefined;
  for (const layer of layers) {
    const count = scatterViewCount(layer);
    layerCount += count;
    hasScatterGroups ||= count > 0;
    if (!hasScatterGroups) {
      const current = layer?.scatterGroups?.views === false ? scatterGroups(layer, false) : undefined;
      hasScatterGroups = !!(current && previous && sameLegend(current, previous));
      previous = current;
    }
  }
  return { layerCount, hasScatterGroups };
}

/** Keep the shortcut in the description, separate from the chart's name. */
export function withScatterGroupHint(instruction: string, enabled: boolean): string {
  return enabled ? `${instruction} ${t('model.scatterGroupHint')}` : instruction;
}
