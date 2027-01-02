/**
 * The order an axis draws its values in, worked out from the order of the
 * summary rows.
 *
 * Tableau does not document the order `getSummaryDataReaderAsync` returns its
 * rows in, and nothing in the API reports an axis's order. What follows was
 * measured on about 170 Tableau Public workbooks (issue #1980), and holds for
 * every kind of mark except a line or an area:
 *
 * - The **last** field on a shelf is the axis inside a pane, and a pane's
 *   marks are listed from the far end of it: the rightmost column first, the
 *   bottom row first.
 * - Every field **before** the last splits the view into panes, and the panes
 *   are listed the way they are read: left to right, top to bottom.
 * - A dimension on a marks card (Color, Detail, ...) groups the marks of a
 *   pane before the axis orders them. So only two rows that agree on every
 *   other dimension say anything about the axis.
 *
 * A line or an area lists its points along itself, already left to right.
 */

import type {
  TableauDimensionColumn,
  TableauFieldInstance,
  TableauRow,
  TableauVisualSpecification,
  WorksheetSnapshot,
} from './types';
import { classifyColumns, toCategoryKey } from './fields';

/** Separator for composite map keys. A NUL cannot occur in a rendered cell. */
export const KEY_SEPARATOR = '\u0000';

/** Where a field sits, and which way the rows list its values. */
export interface AxisPlace {
  readonly shelf: 'columns' | 'rows';
  /**
   * Whether the rows list the values as they are read, left to right or top
   * to bottom, rather than backwards.
   */
  readonly inReadingOrder: boolean;
}

/** An axis's values in order, and whether the rows settle that order. */
export interface AxisOrder {
  readonly keys: string[];
  /** False when the rows leave the place of at least one value open. */
  readonly settled: boolean;
}

/**
 * Every distinct value of one column, in first-appearance order.
 *
 * @param rows - The worksheet's rows.
 * @param viewIndex - The column to read.
 * @returns The distinct rendered values, in the order they first occur.
 */
export function distinctKeys(rows: readonly TableauRow[], viewIndex: number): string[] {
  return [...new Set(rows.map(row => toCategoryKey(row[viewIndex])))];
}

/**
 * Find the shelf a dimension is drawn along.
 *
 * @param spec - The worksheet's visual specification, when it has one.
 * @param dimension - The dimension to find.
 * @returns Its place, or `null` when the row order says nothing known about
 * it: there is no specification, the field is on no shelf, or a card draws
 * lines or areas. A view that mixes those with bars lists both, one forwards
 * and one backwards, and does not say which came first.
 */
export function axisPlace(
  spec: TableauVisualSpecification | undefined,
  dimension: TableauDimensionColumn,
): AxisPlace | null {
  const cards = spec?.marksSpecifications ?? [];
  if (spec === undefined || cards.length === 0
    || cards.some(card => card.primitiveType === 'line' || card.primitiveType === 'area')) {
    return null;
  }
  for (const [shelf, fields] of [['columns', spec.columnFields], ['rows', spec.rowFields]] as const) {
    const index = (fields ?? []).findIndex(field => field.fieldId === dimension.column.fieldId);
    if (index === -1) {
      continue;
    }
    const last = index === fields.length - 1;
    // A continuous field makes no panes, so before the last place it is
    // neither of the two cases that were measured.
    return last || fields[index].columnType === 'discrete'
      ? { shelf, inReadingOrder: !last }
      : null;
  }
  return null;
}

/** Aggregations Tableau reports on a field that keeps the `dimension` role. */
const COMPUTED_PER_MARK: ReadonlySet<string> = new Set(['attr', 'user', 'countd']);

/**
 * Whether a field groups marks, rather than being computed for each of them.
 *
 * @param field - A field of the visual specification.
 * @returns True for a dimension that is not an aggregate such as `ATTR(Name)`.
 */
function groupsMarks(field: TableauFieldInstance): boolean {
  return field.role === 'dimension' && !COMPUTED_PER_MARK.has(field.aggregation);
}

/**
 * Read the order of one axis from the rows.
 *
 * Two rows that agree on every other field that groups marks are in axis
 * order, so each set of such rows gives a run of the axis and the runs are
 * merged. The order of first appearance is not enough: a category with no mark
 * in the first color of a stack would come after every category that has one.
 * It still decides wherever no run does.
 *
 * The other fields are taken from the specification rather than from the
 * classified columns, which hold a whole-number dimension as a measure.
 *
 * @param snapshot - The worksheet.
 * @param dimension - The dimension on the axis.
 * @param place - Where it sits, from {@link axisPlace}.
 * @param readingOrder - Whether to return the values as they are read, left to
 * right or top to bottom, rather than backwards.
 * @returns The values in order.
 */
export function readAxisOrder(
  snapshot: WorksheetSnapshot,
  dimension: TableauDimensionColumn,
  place: AxisPlace,
  readingOrder: boolean,
): AxisOrder {
  const { spec, columns } = snapshot;
  const shelves = [spec?.columnFields ?? [], spec?.rowFields ?? []];
  // `CNT(Category)` and the plain `Category` are both a `count` dimension in the
  // specification; only the column's name tells the aggregate apart.
  const aggregates = new Set(classifyColumns(columns).measures.filter(measure => measure.agg !== undefined).map(measure => measure.viewIndex));
  const panesOf = shelves.map(fields => fields.slice(0, -1));
  const indexesOf = (fields: readonly TableauFieldInstance[]): number[] => {
    const ids = new Set(fields.filter(groupsMarks).map(field => field.fieldId));
    return columns.flatMap((column, index) =>
      ids.has(column.fieldId) && index !== dimension.viewIndex && !aggregates.has(index) ? [index] : []);
  };
  const keyOf = (row: TableauRow, indexes: readonly number[]): string =>
    indexes.map(index => toCategoryKey(row[index])).join(KEY_SEPARATOR);

  const paneFields = indexesOf(panesOf.flat());
  // Panes are listed in order whatever is drawn in them, and whatever later
  // fields of the shelf split them further.
  const others = place.inReadingOrder
    ? indexesOf(panesOf.flatMap((fields) => {
        const own = fields.findIndex(field => field.fieldId === dimension.column.fieldId);
        return own === -1 ? fields : fields.slice(0, own);
      }))
    : indexesOf([
        ...shelves.flat(),
        ...(spec?.marksSpecifications ?? []).flatMap(card => (card.encodings ?? []).map(encoding => encoding.field)),
      ]);

  // Each marks card of a dual axis lists the whole view again, and its own
  // sort can differ, so only the first time a mark's place comes up counts.
  const seen = new Set<string>();
  const panes = new Map<string, TableauRow[]>();
  for (const row of snapshot.rows) {
    const mark = keyOf(row, [dimension.viewIndex, ...others]);
    if (seen.has(mark)) {
      continue;
    }
    seen.add(mark);
    const pane = place.inReadingOrder ? '' : keyOf(row, paneFields);
    const members = panes.get(pane);
    if (members === undefined) {
      panes.set(pane, [row]);
    } else {
      members.push(row);
    }
  }
  // To turn the axis round, turn each pane's marks and leave the panes where
  // they are, unless it is the order of the panes that is wanted.
  const turned = place.inReadingOrder !== readingOrder;
  const ordered = [...panes.values()].flatMap(pane => turned ? pane.reverse() : pane);

  // Each value, in first-appearance order, with the values seen just before it.
  const before = new Map<string, Set<string>>();
  const lastOfRun = new Map<string, string>();
  for (const row of ordered) {
    const key = toCategoryKey(row[dimension.viewIndex]);
    const run = keyOf(row, others);
    const previous = lastOfRun.get(run);
    const predecessors = before.get(key) ?? new Set<string>();
    before.set(key, predecessors);
    if (previous !== undefined) {
      predecessors.add(previous);
    }
    lastOfRun.set(run, key);
  }

  // Place each value after every value known to precede it. The stack stands
  // in for recursion, which a long axis would overflow, and `waiting` breaks
  // the circle two panes sorted differently make.
  const placed = new Set<string>();
  const waiting = new Set<string>();
  for (const key of before.keys()) {
    const stack = [key];
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      waiting.add(top);
      const next = [...before.get(top) ?? []].find(one => !placed.has(one) && !waiting.has(one));
      if (next === undefined || placed.has(top)) {
        placed.add(top);
        stack.pop();
      } else {
        stack.push(next);
      }
    }
  }

  const keys = [...placed];
  return {
    keys,
    // Each value follows the one before it in some run, and no run says the
    // opposite, as two panes sorted differently do.
    settled: keys.every((key, index) => (index === 0 || before.get(key)?.has(keys[index - 1]) === true)
      && !keys.slice(index + 1).some(later => before.get(key)?.has(later))),
  };
}
