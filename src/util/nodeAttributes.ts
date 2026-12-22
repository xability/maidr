/** What a producer says about one node of a graph, by name. */
export type NodeAttributes = Record<string, string | number | boolean>;

/** How many numeric attributes the object list offers a sort by. */
const SORTED_ATTRIBUTES = 3;

/** How many other attributes it offers filters by, one per shared value. */
const FILTERED_ATTRIBUTES = 2;

/**
 * What a string attribute has to spell to count as a number: a plain decimal.
 * `(None, 32)` and `1e3` do not, so a column of shapes is never read as a
 * measure.
 */
const DECIMAL = /^-?\d+(?:\.\d+)?$/;

/**
 * The object list's measure id for a numeric attribute.
 *
 * @param key - The attribute
 * @returns The id
 */
export function attributeMeasureId(key: string): string {
  return `attr:${key}`;
}

/**
 * The object list's filter id for the nodes sharing one attribute value.
 *
 * @param key - The attribute
 * @param value - The value, as announced
 * @returns The id
 */
export function attributeFilterId(key: string, value: string): string {
  return JSON.stringify(['attribute', key, value]);
}

/**
 * An attribute value as the object list sorts it.
 *
 * @param value - The declared value
 * @returns Its number, or null when it is not one
 */
function attributeNumber(value: string | number | boolean): number | null {
  if (typeof value === 'number') {
    return value;
  }
  return typeof value === 'string' && DECIMAL.test(value) ? Number(value) : null;
}

/**
 * One node's numeric attributes, as the object list's measures.
 *
 * @param attributes - What the node declares
 * @param numeric - The attributes the list sorts by
 * @returns The numbers it gives, by measure id
 */
export function attributeMeasures(
  attributes: NodeAttributes | undefined,
  numeric: readonly string[],
): Record<string, number> {
  const declared = new Map(Object.entries(attributes ?? {}));
  const measures: Record<string, number> = {};
  for (const key of numeric) {
    const value = declared.get(key);
    const number = value === undefined ? null : attributeNumber(value);
    if (number !== null) {
      measures[attributeMeasureId(key)] = number;
    }
  }
  return measures;
}

/**
 * The attributes the object list uses, in the order the nodes first declare
 * them.
 *
 * An attribute is a measure when every node declaring it gives a number --
 * a parameter count -- and at least two do, since one value orders nothing.
 * Any other attribute -- a layer type, an output shape -- is a filter for
 * each value two or more nodes share. A few of each, so the sorts and
 * filters stay a short turn of the key.
 *
 * @param nodes - What each node declares
 * @returns The numeric attributes, and the others with their shared values
 */
export function listedAttributes(
  nodes: readonly (NodeAttributes | undefined)[],
): { numeric: string[]; shared: [string, string[]][] } {
  const keys: string[] = [];
  const declaring = new Map<string, number>();
  const notNumbers = new Set<string>();
  const values = new Map<string, Map<string, number>>();
  for (const attributes of nodes) {
    for (const [key, value] of Object.entries(attributes ?? {})) {
      if (!declaring.has(key)) {
        keys.push(key);
      }
      declaring.set(key, (declaring.get(key) ?? 0) + 1);
      if (attributeNumber(value) === null) {
        notNumbers.add(key);
      }
      // As announced, which is how the filter names it.
      const counts = values.get(key) ?? new Map<string, number>();
      counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
      values.set(key, counts);
    }
  }

  const numeric = keys
    .filter(key => !notNumbers.has(key) && (declaring.get(key) ?? 0) >= 2)
    .slice(0, SORTED_ATTRIBUTES);
  const shared = keys
    .filter(key => notNumbers.has(key))
    .slice(0, FILTERED_ATTRIBUTES)
    .map((key): [string, string[]] => [
      key,
      [...(values.get(key) ?? new Map<string, number>())]
        .filter(([, count]) => count >= 2)
        .map(([value]) => value),
    ]);
  return { numeric, shared };
}
