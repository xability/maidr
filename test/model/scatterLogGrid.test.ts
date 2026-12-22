/**
 * @jest-environment jsdom
 */
/**
 * A scatter on a logarithmic axis is cut evenly along the axis as it is
 * drawn. Cells even in value put every point below a fifth of the largest in
 * the first: of incomes from 300 to 100,000, most of the countries.
 */
import type { ScatterTrace } from '@model/scatter';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { describe, expect, it } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { gridBins, gridMiddle, scatterGrid } from '@model/scatterGrid';
import { TraceType } from '@type/grammar';

const DECADES: ScatterPoint[] = [1, 10, 100, 1000, 10_000, 100_000].map((x, i) => ({ x, y: i * 10 }));

function layer(data: ScatterPoint[], axes: MaidrLayer['axes'] = { x: { scale: 'log' } }): MaidrLayer {
  return { id: 'cloud', type: TraceType.SCATTER, axes, data } as MaidrLayer;
}

function open(of: MaidrLayer): ScatterTrace {
  return new Context(new Figure({ id: 'f', subplots: [[{ layers: [of] }]] })).active as ScatterTrace;
}

/** How many points each column of the grid holds. */
function columns(trace: ScatterTrace): number[] {
  const { gridCells } = trace as unknown as { gridCells: { points: unknown[] }[][] };
  return gridCells[0].map((_, col) => gridCells.reduce((sum, row) => sum + row[col].points.length, 0));
}

describe('the grid of a scatter on a logarithmic axis', () => {
  it('cuts the axis evenly in powers of ten', () => {
    const { x, y } = scatterGrid(layer(DECADES))!;

    expect(gridBins(x, 5).map(bin => bin.max)).toEqual([10, 100, 1000, 10_000, 100_000]);
    expect(gridBins(y, 5).map(bin => bin.max)).toEqual([10, 20, 30, 40, 50]);
  });

  it('spreads the points over the columns, and holds every one', () => {
    const even = columns(open(layer(DECADES, {})));
    const log = columns(open(layer(DECADES)));

    expect(even).toEqual([5, 0, 0, 0, 1]);
    expect(log.reduce((sum, count) => sum + count)).toBe(DECADES.length);
    expect(Math.min(...log)).toBeGreaterThan(0);
  });

  it('cuts where the cells are announced to be cut', () => {
    const { x } = scatterGrid(layer([{ x: 2, y: 0 }, { x: 700, y: 9 }]))!;

    expect(gridBins(x, 5).map(bin => bin.min)).toEqual([2, 6.45, 20.8, 67.2, 217]);
  });

  it('gives the edges the digits it takes to tell them apart', () => {
    const { x } = scatterGrid(layer([{ x: 1000, y: 0 }, { x: 1001, y: 9 }]))!;
    const edges = gridBins(x, 10).map(bin => bin.max);

    expect(new Set(edges).size).toBe(10);
    expect([...edges].sort((a, b) => a - b)).toEqual(edges);
  });

  it('leaves out a point the axis cannot draw', () => {
    const { x, y } = scatterGrid(layer([{ x: 0, y: 900 }, { x: -5, y: 1 }, ...DECADES]))!;

    expect(x).toMatchObject({ min: 1, max: 100_000 });
    expect(y).toMatchObject({ min: 0, max: 50 });
  });

  it('starts in a cell that holds a point, and reads the one it cannot draw in columns', () => {
    const trace = open(layer([{ x: 0, y: 20 }, ...DECADES]));

    expect(columns(trace).reduce((sum, count) => sum + count)).toBe(DECADES.length);
    trace.setGridMode(true);
    trace.resetToInitialEntry();
    const { gridCells, gridRow, gridCol } = trace as unknown as {
      gridCells: { points: ScatterPoint[] }[][];
      gridRow: number;
      gridCol: number;
    };
    expect(gridCells[gridRow][gridCol].points).toEqual([expect.objectContaining({ x: 1 })]);

    trace.setGridMode(false);
    const { xPoints } = trace as unknown as { xPoints: { x: number }[] };
    expect(xPoints.map(point => point.x)).toContain(0);
  });

  it('has none when no two points are drawn apart on it', () => {
    expect(scatterGrid(layer([{ x: 0, y: 1 }, { x: 10, y: 2 }]))).toBeNull();
    expect(scatterGrid(layer([{ x: 0, y: 1 }, { x: -1, y: 2 }]))).toBeNull();
  });

  it('ignores a step in value on it, and keeps the one of a linear axis beside it', () => {
    const { x, y } = scatterGrid(layer(DECADES, {
      x: { scale: 'log', min: 0, max: 100_000, tickStep: 50_000 },
      y: { min: 0, max: 60, tickStep: 20 },
    }))!;

    expect(gridBins(x, 5)).toHaveLength(5);
    expect(x.min).toBe(1);
    expect(y).toEqual({ min: 0, max: 60, step: 20 });
  });

  it('reads an axis declared linear as one that declares nothing', () => {
    expect(scatterGrid(layer(DECADES, { x: { scale: 'linear' } }))).toEqual(scatterGrid(layer(DECADES, {})));
  });

  it('is divided again in powers of ten, the reader kept where they were', () => {
    const trace = open(layer(DECADES));
    trace.setGridMode(true);
    trace.setGridDivision({ rows: 5, cols: 10 });

    const cells = (trace as unknown as { gridCells: { xRange: { min: number; max: number } }[][] }).gridCells;
    expect(cells[0]).toHaveLength(10);
    expect(cells[0][1].xRange).toEqual({ min: 3.16, max: 10 });
  });

  it('has the middle of a cell where the axis draws it', () => {
    const { x, y } = scatterGrid(layer(DECADES))!;

    expect(gridMiddle(x, { min: 10, max: 1000 })).toBeCloseTo(100);
    expect(gridMiddle(y, { min: 10, max: 20 })).toBe(15);
  });
});
