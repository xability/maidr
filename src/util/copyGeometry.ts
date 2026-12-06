/**
 * Keeps MAIDR's hidden copy of a mark where the mark is.
 *
 * A trace holds a hidden copy of each mark it outlines, taken when the reader
 * enters the chart, and every outline is copied from it. A chart that is
 * still animating its marks in at that moment -- Highcharts, AnyChart, an
 * ECharts entrance -- moves them on afterwards by rewriting their attributes,
 * and the copies kept the place each mark had at that moment: a pie slice
 * outlined 102 px off the slice for as long as the reader stayed in the chart
 * (#1809).
 *
 * Each copy `Svg.cloneHidden` and `Svg.selectAllElements` make is
 * recorded here with its mark and the mark's geometry when it was copied, so
 * the copy can be brought to where the mark is now. A copy its trace has
 * reshaped since -- a part cut from the mark, a box narrowed to its median --
 * no longer has that geometry, and is left as the trace made it.
 */

/** The attributes that place and size a mark, which a chart moves it by. */
export const GEOMETRY_ATTRIBUTES: readonly string[] = [
  'x',
  'y',
  'width',
  'height',
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x1',
  'y1',
  'x2',
  'y2',
  'points',
  'transform',
];

interface CopyRecord {
  /** The chart's own element the copy was made of. */
  readonly mark: Element;
  /** The geometry the copy was made with, or last brought to. */
  geometry: string;
}

const records = new WeakMap<Element, CopyRecord>();

/**
 * Where an element and everything in it is drawn: its geometry attributes,
 * then its children's, in order.
 *
 * @param element - A mark or a copy of one
 * @returns A key two elements share only when they are drawn alike
 */
function geometryOf(element: Element): string {
  const own = [element.tagName, ...GEOMETRY_ATTRIBUTES.map(name => element.getAttribute(name) ?? '')].join('|');
  return element.children.length === 0
    ? own
    : `${own}[${Array.from(element.children, geometryOf).join(',')}]`;
}

/**
 * Whether two elements are made of the same elements, in the same order.
 *
 * @param a - One element
 * @param b - The other
 * @returns True when every child of one has a child of the same tag in the other
 */
function sameStructure(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName || a.children.length !== b.children.length) {
    return false;
  }
  for (let i = 0; i < a.children.length; i++) {
    if (!sameStructure(a.children[i], b.children[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Writes one element's geometry onto another of the same structure.
 *
 * @param from - The mark
 * @param to - Its copy
 */
function writeGeometry(from: Element, to: Element): void {
  for (const name of GEOMETRY_ATTRIBUTES) {
    const value = from.getAttribute(name);
    if (value === null) {
      to.removeAttribute(name);
    } else if (to.getAttribute(name) !== value) {
      to.setAttribute(name, value);
    }
  }
  for (let i = 0; i < from.children.length; i++) {
    writeGeometry(from.children[i], to.children[i]);
  }
}

/**
 * Records a hidden copy just made of a mark.
 *
 * @param mark - The chart's own element
 * @param copy - The copy, as made, before anything reshapes it
 */
export function recordCopy(mark: Element, copy: Element): void {
  records.set(copy, { mark, geometry: geometryOf(mark) });
}

/**
 * The mark a recorded copy was made of, while the mark is still drawn.
 *
 * @param copy - A hidden copy
 * @returns The mark, or null for an element that is no recorded copy or
 *   whose mark the chart has removed
 */
export function markOfCopy(copy: Element): Element | null {
  const record = records.get(copy);
  return record !== undefined && record.mark.isConnected ? record.mark : null;
}

/**
 * Brings a recorded copy to where its mark is drawn now.
 *
 * Nothing changes for a copy its trace has reshaped since it was made, for a
 * mark the chart has removed or rebuilt with other elements, or for a mark
 * that has not moved.
 *
 * @param copy - A hidden copy
 * @returns True when the copy was moved
 */
export function refreshCopy(copy: Element): boolean {
  const record = records.get(copy);
  if (record === undefined || !record.mark.isConnected) {
    return false;
  }
  if (geometryOf(copy) !== record.geometry) {
    return false;
  }
  const now = geometryOf(record.mark);
  if (now === record.geometry || !sameStructure(record.mark, copy)) {
    return false;
  }
  writeGeometry(record.mark, copy);
  record.geometry = now;
  return true;
}
