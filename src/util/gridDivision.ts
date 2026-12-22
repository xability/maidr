import type { GridDivision } from '@type/navigation';

/** The most rows, and the most columns, a reader can ask a grid for. */
export const MAX_GRID_DIVISION = 100;

/** `4 6`, `4x6`, `4 by 6`, `4,6`, or a single number for as many of both. */
const DIVISION = /^(\d+)(?:(?:\s*(?:[x×*,]|by)\s*|\s+)(\d+))?$/i;

/**
 * Reads a grid size as a reader types it: rows, then columns.
 * @param text - What was typed
 * @returns The division, or null when it is not one or is out of range
 */
export function parseGridDivision(text: string): GridDivision | null {
  // NFKC folds the full-width digits and spaces an East Asian input method types.
  const match = DIVISION.exec(text.normalize('NFKC').trim());
  if (match === null) {
    return null;
  }
  const rows = Number(match[1]);
  const cols = match[2] === undefined ? rows : Number(match[2]);
  const inRange = (count: number): boolean => count >= 1 && count <= MAX_GRID_DIVISION;
  return inRange(rows) && inRange(cols) ? { rows, cols } : null;
}

/**
 * Whether two divisions cut a grid the same way.
 * @param a - One division
 * @param b - The other
 * @returns True when their rows and columns match
 */
export function sameDivision(a: GridDivision, b: GridDivision): boolean {
  return a.rows === b.rows && a.cols === b.cols;
}
