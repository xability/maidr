import { describe, expect, test } from '@jest/globals';
import { MAX_GRID_DIVISION, parseGridDivision } from '@util/gridDivision';

describe('parseGridDivision', () => {
  test.each(['4 6', '  4   6 ', '4x6', '4 X 6', '4×6', '4*6', '4,6', '4, 6', '4 by 6', '４　６'])(
    'reads %j as 4 rows and 6 columns',
    (text) => {
      expect(parseGridDivision(text)).toEqual({ rows: 4, cols: 6 });
    },
  );

  test('reads one number as that many of both', () => {
    expect(parseGridDivision('5')).toEqual({ rows: 5, cols: 5 });
  });

  test.each(['', ' ', '0', '4 0', '-3', '4.5', '4 6 8', 'four', '4 x', `${MAX_GRID_DIVISION + 1}`])(
    'refuses %j',
    (text) => {
      expect(parseGridDivision(text)).toBeNull();
    },
  );
});
