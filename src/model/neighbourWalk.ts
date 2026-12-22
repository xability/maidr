import type { Coordinate } from '@type/movable';

/** One step of a walk: which neighbour of which item the cursor is on. */
export interface WalkStep<T> {
  /** The item whose neighbours are walked. */
  readonly from: T;
  /** Which of its neighbour lists, as the rotor unit's key. */
  readonly key: string;
  /** How far along that list the walk is. */
  readonly index: number;
  /** How long the list is. */
  readonly total: number;
  /** The press that began walking this list. */
  readonly way: 'left' | 'right';
  /** Where the step left the cursor. */
  readonly at: Coordinate;
}

/** How a trace answers a {@link NeighbourWalk}. */
export interface NeighbourWalkOptions<T> {
  /** An item's neighbours on one rotor unit, in the order they are walked. */
  readonly neighbours: (item: T, key: string) => readonly T[];
  /** Where an item is on the grid the cursor walks. */
  readonly place: (item: T) => Coordinate;
  /**
   * Whether Left or Right past the last neighbour goes on with the neighbours
   * of the item reached, the way the walk began, rather than stopping.
   */
  readonly carriesOn?: boolean;
  /**
   * Whether Down may lead from an item straight back to the one just come
   * from, when that is the only way on. A loop in a directed graph does; a
   * border does not, being the one line crossed both ways. Never, when left
   * out.
   */
  readonly returns?: (item: T, to: T, key: string) => boolean;
}

/**
 * The walk a rotor unit makes from an item to the items it is joined to.
 *
 * Left and Right step through one item's neighbours. Down goes on from the
 * neighbour reached to its own, and Up undoes one Down at a time, so a reader
 * can look several items away without remembering the route.
 *
 * It holds the item the walk started from, because a step lands on another
 * item with neighbours of its own: a list taken from the cursor would be a
 * different one on every press.
 */
export class NeighbourWalk<T> {
  private step: WalkStep<T> | null = null;

  /**
   * The step each later walk set out from, oldest first, or null where one set
   * out from an item no walk had reached.
   */
  private readonly trail: (WalkStep<T> | null)[] = [];

  /**
   * Creates a walk that has not started.
   *
   * @param options - How the trace answers for its items
   */
  public constructor(private readonly options: NeighbourWalkOptions<T>) {}

  /**
   * The walk's last step, while the cursor is still where it left it.
   *
   * @param row - The cursor's row
   * @param col - The cursor's column
   * @returns The step, or null when no walk is in progress
   */
  public at(row: number, col: number): WalkStep<T> | null {
    const { step } = this;
    return step !== null && step.at.row === row && step.at.col === col ? step : null;
  }

  /** Ends the walk, and forgets the way back along it. */
  public end(): void {
    this.step = null;
    this.trail.length = 0;
  }

  /**
   * Takes one press of the walk.
   *
   * A press on another unit than the walk's sets out from the item reached,
   * and Up still leads back past it.
   *
   * @param item - The item under the cursor
   * @param cursor - Where the cursor is
   * @param key - The active rotor unit's key
   * @param direction - The key's direction
   * @returns Where the cursor goes, or null when there is nothing that way
   */
  public move(
    item: T,
    cursor: Coordinate,
    key: string,
    direction: 'left' | 'right' | 'up' | 'down',
  ): Coordinate | null {
    const step = this.at(cursor.row, cursor.col);
    if (direction === 'up') {
      return this.retrace(step);
    }
    if (direction === 'down') {
      const neighbours = this.options.neighbours(item, key);
      const onward = neighbours.findIndex(other => other !== step?.from);
      // Only on the unit that led here: on the other one, the way back is the
      // very edge just followed, read from its far end.
      const loops = onward === -1 && step !== null && step.key === key
        && (this.options.returns?.(item, step.from, key) ?? false);
      const index = loops ? 0 : onward;
      return this.setOut(step, item, key, index, 'right');
    }
    if (step === null || step.key !== key) {
      return this.setOut(step, item, key, this.firstIndex(item, key, direction), direction);
    }

    const index = step.index + (direction === 'right' ? 1 : -1);
    const target = this.options.neighbours(step.from, key)[index];
    if (target !== undefined) {
      const at = this.options.place(target);
      this.step = { ...step, index, at };
      return at;
    }
    // Only the way the walk runs: a press back past the neighbour it began
    // with would otherwise set off again from there, not retrace anything.
    return this.options.carriesOn && step.way === direction && item !== step.from
      ? this.setOut(step, item, key, this.firstIndex(item, key, direction), direction)
      : null;
  }

  /** The end of an item's neighbours that a press enters from. */
  private firstIndex(item: T, key: string, direction: 'left' | 'right'): number {
    return direction === 'right' ? 0 : this.options.neighbours(item, key).length - 1;
  }

  /** Starts on an item's neighbours, keeping the way back to `previous`. */
  private setOut(
    previous: WalkStep<T> | null,
    from: T,
    key: string,
    index: number,
    way: 'left' | 'right',
  ): Coordinate | null {
    const neighbours = this.options.neighbours(from, key);
    const target = neighbours[index];
    if (target === undefined) {
      return null;
    }
    if (previous === null) {
      // The reader moved some other way since: that route is not this one's.
      this.trail.length = 0;
    }
    this.trail.push(previous);
    const at = this.options.place(target);
    this.step = { from, key, index, total: neighbours.length, way, at };
    return at;
  }

  /** Goes back to the item being walked from, and to the step that led there. */
  private retrace(step: WalkStep<T> | null): Coordinate | null {
    if (step === null) {
      return null;
    }
    this.step = this.trail.pop() ?? null;
    return this.options.place(step.from);
  }
}
