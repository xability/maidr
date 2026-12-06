import type { Maidr } from '@type/grammar';
import { describe, expect, test } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { TraceType } from '@type/grammar';

/**
 * A reader who enters the first subplot straight from the lobby, before any
 * arrow key, and then presses Escape is told "subplot 1 of 2". The lobby's
 * next arrow key has to step from there. It used to re-announce subplot 1,
 * because the figure's cursor still counted as not yet entered and its first
 * move entered instead of stepping (#1824).
 */
function twoPanels(rows: number, cols: number): Maidr {
  const cell = (id: string): { layers: Maidr['subplots'][number][number]['layers'] } => ({
    layers: [{ id, type: TraceType.BAR, data: [{ x: 'A', y: 1 }] }],
  });
  const subplots = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => cell(`${r}-${c}`)));
  return { id: 'lobby-after-exit', subplots };
}

describe('the lobby after Escape from a subplot entered without moving', () => {
  test('the first Right steps to the next subplot', () => {
    const figure = new Figure(twoPanels(1, 2));
    const context = new Context(figure);

    expect(context.enterSubplot()).toBe(true);
    context.exitSubplot();
    expect([figure.row, figure.col]).toEqual([0, 0]);

    context.moveOnce('FORWARD');
    expect([figure.row, figure.col]).toEqual([0, 1]);
  });

  test('the first Up or Down steps to the next subplot in a column', () => {
    const figure = new Figure(twoPanels(2, 1));
    const context = new Context(figure);

    context.enterSubplot();
    context.exitSubplot();
    context.moveOnce('UPWARD');
    expect([figure.row, figure.col]).toEqual([1, 0]);
  });

  test('a move toward no subplot says so instead of announcing the same one', () => {
    const figure = new Figure(twoPanels(1, 2));
    const context = new Context(figure);

    context.enterSubplot();
    context.exitSubplot();
    // False is what makes the figure report out of bounds ("No more subplots").
    expect(figure.moveOnce('BACKWARD')).toBe(false);
    expect([figure.row, figure.col]).toEqual([0, 0]);
  });

  test('the lobby before any entry still enters on its first arrow key', () => {
    const figure = new Figure(twoPanels(1, 2));
    const context = new Context(figure);

    context.moveOnce('FORWARD');
    expect([figure.row, figure.col]).toEqual([0, 0]);
    context.moveOnce('FORWARD');
    expect([figure.row, figure.col]).toEqual([0, 1]);
  });
});
