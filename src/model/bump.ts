import type { RotorFilterUnit } from '@model/abstract';
import type { ExtremaTarget } from '@type/extrema';
import type { LinePoint, MaidrLayer } from '@type/grammar';
import type { MovableDirection } from '@type/movable';
import type { BrailleState, DescriptionState, TextState, TraceState } from '@type/state';
import type { ListedMeasure } from '@util/objectList';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { isMeasured } from './bar';
import { extremumAt } from './extremaTarget';
import { LineTrace } from './line';

/**
 * Rotor units for jumping between the periods where a rank actually moved.
 *
 * A bump chart is read for its overtakes, and they are sparse: a twelve-team
 * table over a season is mostly periods where nothing changed, so a reader
 * scanning every column to find the three that matter spends the navigation on
 * the uninteresting part. These are the candlestick's bullish/bearish filters
 * applied to the event this chart is drawn for.
 */
function rankRotorUnits(): readonly RotorFilterUnit[] {
  return [
    { key: 'gained', label: t('model.rotorUnitRankGained'), noun: t('model.rotorNounRankGain') },
    { key: 'lost', label: t('model.rotorUnitRankLost'), noun: t('model.rotorNounRankLoss') },
  ];
}

/** The layers already told to say `firstPlace`, so a figure built twice warns once. */
const askedForFirstPlace = new Set<string>();

/**
 * Says, once per layer, that Up and Down were turned round from the line's
 * rule on a reading of the drawing alone, and how to say so instead.
 *
 * Asked of the producer because the reading changed the keys: before it was
 * measured, a layer that did not say moved Up to the next larger rank, and a
 * page or adapter that knows how it draws the chart can state it rather than
 * leave it to be read.
 *
 * @param id - The layer's id
 */
function askForFirstPlace(id: string): void {
  if (askedForFirstPlace.has(id)) {
    return;
  }
  askedForFirstPlace.add(id);
  console.warn(
    `[BumpTrace] Layer "${id}" does not say where first place is drawn. Read `
    + 'from the chart, first place is at the top, so Up moves to the place one '
    + 'better rather than to the next larger rank number. Set '
    + '`firstPlace: \'top\'` on the layer to say so, or `\'bottom\'` if the '
    + 'reading is wrong.',
  );
}

/**
 * How far down the page the centre of the marker the highlight holds for a
 * point is drawn.
 *
 * @param cell - The highlight's marker, or markers, for one point
 * @returns The centre's distance from the top of the viewport; null when the
 *   point has no marker, and NaN when the chart is not laid out yet
 */
function markerCentreY(cell: SVGElement[] | SVGElement | undefined): number | null {
  const marker = Array.isArray(cell) ? cell[0] : cell;
  if (marker === undefined) {
    return null;
  }
  const box = marker.getBoundingClientRect();
  if (box.top === 0 && box.width === 0 && box.height === 0) {
    return Number.NaN;
  }
  return box.top + box.height / 2;
}

/**
 * Trace implementation for bump charts -- rank over time, one line per
 * competitor.
 *
 * Structurally a multi-line layer, so navigation, braille and highlighting
 * transfer. What is different is that **the y axis is a rank**, and a rank is
 * not a magnitude: it is inverted, bounded by the number of competitors, and
 * meaningful only relative to the others in the same period.
 *
 * Two consequences, and both are the difference between a readable chart and a
 * misleading one.
 *
 * **The pitch is inverted.** Rank 1 is the best position and the smallest
 * number, so sonifying it as a magnitude makes the leader sound like the
 * loser: a team climbing the table would be heard falling, on every move, with
 * nothing to say the reading was upside down. The bounds are handed to the
 * audio service the other way round, so first place is the highest note.
 *
 * **The change travels with the position.** What a reader wants from a bump
 * chart is who overtook whom, and that is not recoverable from hearing a
 * sequence of ranks one at a time -- it means holding the previous period's
 * number while navigating to the next and subtracting by ear, for every
 * competitor. So each point announces the places gained or lost alongside the
 * rank, and the rotor can jump between the periods where something moved.
 *
 * A *slope graph* of values is not this: two points per series on a value axis
 * is a line layer with two samples, which the line trace already reads
 * correctly. What makes this a type of its own is the rank.
 *
 * The same inversion runs through the keys. Where first place is drawn at the
 * top, Up moves to the next better place rather than the next larger number
 * ({@link findVerticalTarget}); which end it is drawn at is declared by the
 * producer or read from the drawing ({@link firstPlaceOnTop}). And `]` goes to
 * the best place, the highest note, however the chart is drawn
 * ({@link getExtremaTargets}).
 */
export class BumpTrace extends LineTrace {
  /** Best (numerically smallest) and worst rank anywhere in the chart. */
  private readonly bestRank: number;
  private readonly worstRank: number;

  /**
   * Places gained since the previous period, per competitor per period.
   *
   * Positive is an improvement -- a move towards rank 1 -- so the sign reads
   * the way a reader means it rather than the way the numbers subtract.
   * `undefined` in the first period, which has nothing to compare against and
   * must not be reported as "no change".
   */
  private readonly moves: (number | undefined)[][];

  /** How many periods the longest competitor runs to. */
  private readonly periods: number;

  /** Cached rotor units; see the constructor for why they are precomputed. */
  private readonly rotorUnits: readonly RotorFilterUnit[];

  /**
   * Where the producer says first place is drawn, if it says
   * ({@link MaidrLayer.firstPlace}).
   */
  private readonly declaredFirstPlace?: 'top' | 'bottom';

  /**
   * Whether first place was measured to be drawn at the top, once measured;
   * `null` until then. See {@link firstPlaceOnTop}.
   */
  private measuredFirstPlaceOnTop: boolean | null = null;

  /**
   * Creates a new bump trace.
   *
   * @param layer - The MAIDR layer carrying the ranks
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    // `MathUtil` rather than a spread into `Math.min`: the same helpers
    // `LineTrace` uses per row, without the call-stack limit a spread carries
    // on a large table and with one answer for an empty chart. Over the
    // measured ranks only, as `LineTrace` filters its per-row range: a gap is
    // NaN, and one NaN in the spread made both bounds NaN and every point in
    // the chart, gap or not, unplayable.
    const measured = this.lineValues.flat().filter(isMeasured);
    this.bestRank = MathUtil.safeMin(measured);
    this.worstRank = MathUtil.safeMax(measured);

    // The longest competitor, not row 0's. A table where one competitor
    // joined late is ragged, and reading row 0's length would take some other
    // row's *middle* period for its last one -- reporting the wrong finisher
    // and the wrong net move, quietly, since the comparison just fails rather
    // than erroring.
    this.periods = this.lineValues.reduce(
      (longest, row) => Math.max(longest, row.length),
      0,
    );

    // A period the competitor was not ranked in holds NaN, and a move into
    // or out of it would be NaN too -- which is not `undefined`, so the text
    // would read it out as a change and the rotor gate would count it as a
    // rank that moved. There is no previous rank to compare against, which
    // is the first period's situation, and it is treated the same way.
    this.moves = this.lineValues.map(row =>
      row.map((rank, column) => {
        const previous = row[column - 1];
        return column === 0 || !isMeasured(rank) || !isMeasured(previous)
          ? undefined
          : previous - rank;
      }));

    // Precomputed, as `Candlestick` precomputes its trend units and for the
    // same reason: the ranks are fixed at construction and the rotor service
    // asks for this twice per keystroke.
    this.rotorUnits = this.moves.some(row =>
      row.some(move => move !== undefined && move !== 0))
      ? rankRotorUnits()
      : [];

    this.declaredFirstPlace = layer.firstPlace;
  }

  /**
   * The register every rank is heard on: the whole table's ranks, handed to
   * the service the other way round so `interpolate` maps the best rank to
   * the top of the register.
   *
   * `LineTrace` would give the leader the lowest note it has, which is the
   * reading a reader would have to consciously invert on every single move.
   * Scaled across the whole chart rather than per row: every competitor is
   * ranked in the same table, so their positions are comparable. The tone at
   * the cursor and the chord at a period two competitors share both read
   * this, so they are inverted alike; the braille is not (see `braille`).
   *
   * @returns The worst rank as the bottom of the register, the best as the top
   */
  protected override get valueRange(): { readonly min: number; readonly max: number } {
    return { min: this.worstRank, max: this.bestRank };
  }

  /**
   * The ranks as they are, against the whole table's range the right way up:
   * rank 1 is the lowest dot (docs/BRAILLE.md, "Bump chart"). The encoder maps
   * a value to a dot height, and handed the inverted register it would place
   * every cell outside the range it is given.
   *
   * Built on the line's state, so every other field follows it. `values` is
   * restated, as `ParallelTrace` does, because `super.braille` is typed as
   * every braille state: with only `min` and `max` replaced, a box plot's
   * `values` would stay in the type of the result, and it would match none.
   *
   * @returns The braille state, scaled from the best rank to the worst
   */
  protected override get braille(): BrailleState {
    const base = super.braille;
    if (base.empty) {
      return base;
    }

    return {
      ...base,
      values: this.lineValues,
      min: this.lineValues.map(() => this.bestRank),
      max: this.lineValues.map(() => this.worstRank),
    };
  }

  protected override get text(): TextState {
    const base = super.text;
    const move = this.moves[this.row]?.[this.col];

    if (move === undefined) {
      // The first period has nothing to compare against. Saying "no change"
      // would report a stability the chart does not claim.
      return base;
    }

    // Named by direction rather than signed, for the reason the dumbbell
    // gives: "Places gained is 2" needs no interpretation, while "-2" asks
    // the reader to hear a minus sign and work out which way it points --
    // on a rank axis, where the arithmetic already runs backwards.
    return {
      ...base,
      stack: {
        label: t(
          move > 0
            ? 'model.asidePlacesGained'
            : move < 0 ? 'model.asidePlacesLost' : 'model.asideChange',
        ),
        value: Math.abs(move),
      },
    };
  }

  protected override get groupFallbackLabel(): string {
    // Announced beside the competitor's own name on every move, so inheriting
    // the line's "Group" puts two words for one referent in one sentence --
    // "Competitor 1 of 4, Group is Ash".
    return t('model.nounCompetitor');
  }

  protected override get seriesLabels(): {
    count: string;
    perSeries: string;
    names: string;
    column: string;
  } {
    return {
      count: t('model.statNumberOfCompetitors'),
      perSeries: t('model.statPeriods'),
      names: t('model.statCompetitorNames'),
      column: t('model.nounCompetitor'),
    };
  }

  public override get description(): DescriptionState {
    const base = super.description;

    // `LineTrace` reports Min value and Max value, which on a rank axis are
    // "somebody came first" and "somebody came last" -- true of every bump
    // chart ever drawn, and so worth nothing.
    const stats = base.stats.filter(
      stat => stat.label !== t('model.statMinValue')
        && stat.label !== t('model.statMaxValue'),
    );

    // What a rank axis does carry, and what dropping those two left the reader
    // without: how many positions the table ranks across, and whether anything
    // moved at all -- a twelve-team season with two overtakes and one with
    // forty read identically. Zero changes is a real reading of a chart where
    // nobody moved, and a number renders rather than being blanked.
    stats.push(
      { label: t('model.statRanksShown'), value: MathUtil.spannedOrMissing(this.bestRank, this.worstRank) },
      {
        label: t('model.statRankChanges'),
        value: this.moves
          .flat()
          .filter(move => move !== undefined && move !== 0)
          .length,
      },
    );

    // Looked up by x, not by column: a competitor who joined late may be
    // written as a shorter row, whose column 0 is a later period than the
    // table's first. Nor does any one row necessarily span the table -- A over
    // R1..R3 and B over R2..R4 -- so the first and last period come from every
    // row: numeric x by value, otherwise the row end no other row runs past.
    const rows = this.points.filter(line => line.length > 0);
    const xs = rows.flat().map(point => point.x);
    let firstX: LinePoint['x'] | undefined;
    let lastX: LinePoint['x'] | undefined;
    if (xs.length > 0 && xs.every(x => typeof x === 'number')) {
      firstX = Math.min(...(xs as number[]));
      lastX = Math.max(...(xs as number[]));
    } else {
      const starts = rows.map(line => line[0].x);
      const ends = rows.map(line => line[line.length - 1].x);
      firstX = starts.find(x =>
        rows.every(line => line.findIndex(point => point.x === x) <= 0),
      ) ?? starts[0];
      lastX = ends.findLast(x =>
        rows.every((line) => {
          const at = line.findIndex(point => point.x === x);
          return at === -1 || at === line.length - 1;
        }),
      ) ?? ends[ends.length - 1];
    }
    const leaderAt = (x: LinePoint['x'] | undefined): string | null => {
      if (x === undefined) {
        return null;
      }
      let best: number | null = null;
      let bestRank = Infinity;
      for (const [row, ranks] of this.lineValues.entries()) {
        const column = this.points[row].findIndex(point => point.x === x);
        // `isMeasured`, not a check for `undefined`: a period the competitor
        // was not ranked in holds NaN, which passed that guard and then lost
        // every comparison below -- so a gap in row 0 made row 0 the leader
        // of a period it was not in, and nothing could displace it.
        if (column === -1 || !isMeasured(ranks[column])) {
          continue;
        }
        const rank = ranks[column];
        if (best === null || rank < bestRank) {
          best = row;
          bestRank = rank;
        }
      }
      return best === null ? null : this.groupNameAt(best);
    };

    if (this.periods > 0) {
      const first = leaderAt(firstX);
      const last = leaderAt(lastX);
      if (first !== null) {
        stats.push({ label: t('model.statLedAtTheStart'), value: first });
      }
      if (last !== null) {
        stats.push({ label: t('model.statLedAtTheEnd'), value: last });
      }
    }

    // Both directions, not the larger of the two. They are different
    // findings -- who came up and who went down -- and a chart whose biggest
    // climb and biggest fall are the same size is the ordinary case rather
    // than a rare one, since ranks are a permutation: somebody's gain is
    // somebody else's loss. Reporting the winner of that tie would drop one
    // of the two facts on exactly the charts where both are most obviously
    // present.
    const climber = this.extremeMover('up');
    const faller = this.extremeMover('down');
    if (climber !== null) {
      stats.push({
        label: t('model.statClimbedFurthest'),
        value: t('model.nameWithValue', {
          name: this.groupNameAt(climber.row),
          value: BumpTrace.inPlaces(climber.places),
        }),
      });
    }
    if (faller !== null) {
      stats.push({
        label: t('model.statFellFurthest'),
        value: t('model.nameWithValue', {
          name: this.groupNameAt(faller.row),
          value: BumpTrace.inPlaces(-faller.places),
        }),
      });
    }

    return { ...base, stats };
  }

  /**
   * A net move, with the noun the per-point announcement gives it.
   *
   * "Cyan, 3" is three what -- places, periods, third position? Navigation
   * says "Places gained is 3", and the description was the one surface that
   * dropped the word.
   *
   * @param places - How many places were gained or lost
   * @returns The count and its unit
   */
  private static inPlaces(places: number): string {
    return t(places === 1 ? 'model.placesOne' : 'model.placesMany', { count: places });
  }

  /**
   * The competitor who moved furthest in one direction over the whole chart.
   *
   * Answers null when nobody moved that way, rather than naming whoever moved
   * least: "climbed furthest: Ash, 0 places" reports a rise on a chart where
   * every rank fell.
   *
   * Ties take the first, as {@link DumbbellTrace} does -- somebody has to be
   * named, and the earlier row is at least stable across renders.
   *
   * @param direction - Whether to find the biggest climb or the biggest fall
   * @returns The row and its net places gained (negative for a fall), or null
   */
  private extremeMover(
    direction: 'up' | 'down',
  ): { row: number; places: number } | null {
    if (this.lineValues.length === 0 || this.periods < 2) {
      return null;
    }

    let best: { row: number; places: number } | null = null;
    for (const [row, ranks] of this.lineValues.entries()) {
      // A competitor's own first and last *measured* periods, not the table's
      // ends. One that joined late or dropped out is spelled either as a
      // shorter row or as a full-length one holding `null` at the periods it
      // missed (#925), and the second spelling put NaN at the end of the
      // subtraction -- which fails both comparisons below rather than one, so
      // the competitor was dropped from the climb and the fall alike.
      const measured = ranks.filter(isMeasured);
      if (measured.length < 2) {
        continue;
      }
      const places = measured[0] - measured[measured.length - 1];
      const moved = direction === 'up' ? places > 0 : places < 0;
      if (!moved) {
        continue;
      }
      if (best === null || Math.abs(places) > Math.abs(best.places)) {
        best = { row, places };
      }
    }
    return best;
  }

  public override get state(): TraceState {
    const base = super.state;
    if (base.empty) {
      return base;
    }

    return { ...base, plotType: this.spokenPlotType(t('model.plotTypeBump')) };
  }

  /**
   * Up and Down follow the table as it is drawn.
   *
   * A line moves Up to the next larger value, because a line draws its larger
   * values higher. A bump chart usually draws first place -- the smallest
   * number -- at the top, so read the line's way Up went to the next place
   * down the table, the reader and the highlight moved down the page, and
   * Down from first place said "No more data to display". Where first place
   * is drawn at the top ({@link firstPlaceOnTop}), the key's direction is
   * turned round before the line answers it; a chart drawn the other way up
   * keeps the line's.
   *
   * @param direction - UPWARD for the place drawn above, DOWNWARD for the place drawn below
   * @returns The row and column to move to, or null past the top or bottom place
   */
  protected override findVerticalTarget(
    direction: 'UPWARD' | 'DOWNWARD',
  ): { row: number; col: number } | null {
    return super.findVerticalTarget(this.valueDirection(direction));
  }

  /**
   * Control + Up and Down go to the place drawn at the top and at the bottom,
   * by the same rule as {@link findVerticalTarget}: on a chart with first
   * place at the top, Control + Up is first place rather than last.
   *
   * @param direction - The key's direction
   * @returns Whether the cursor moved
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    if (direction !== 'UPWARD' && direction !== 'DOWNWARD') {
      return super.moveToExtreme(direction);
    }
    return super.moveToExtreme(this.valueDirection(direction));
  }

  /**
   * Which way through the ranks a vertical key goes.
   *
   * @param direction - The key's direction
   * @returns The direction in rank numbers: UPWARD for larger ones
   */
  private valueDirection(direction: 'UPWARD' | 'DOWNWARD'): 'UPWARD' | 'DOWNWARD' {
    if (!this.firstPlaceOnTop()) {
      return direction;
    }
    return direction === 'UPWARD' ? 'DOWNWARD' : 'UPWARD';
  }

  /**
   * Whether first place is drawn at the top of the chart.
   *
   * What the producer declares in {@link MaidrLayer.firstPlace}, when it
   * does. Otherwise it is read from the drawing, the way `GanttTrace` reads
   * which end its first lane is at: the markers the highlight holds sit on
   * the points, so within one competitor's line, its best place drawn above
   * its worst means first place is at the top. Summed over every line whose
   * place changes, so one line does not decide it alone.
   *
   * With nothing to measure -- no highlight, a chart drawn to a canvas, a
   * highlight that outlines a whole line, lines whose places never change --
   * the line's own rule is kept, Up moving to the next larger number, as it
   * always has. Measured when first asked rather than at construction, when
   * the chart may not be laid out yet. Until it is, or while the drawing says
   * nothing either way -- every mark drawn level, as in a chart still being
   * laid out, or no line whose place changes -- the line's rule answers and
   * the next key measures again. Only a reading that shows which way is kept:
   * a rank axis does not turn over when the chart is resized, and marks still
   * moving into place keep their order on the way.
   *
   * @returns True when Up and Down have to be turned round
   */
  private firstPlaceOnTop(): boolean {
    if (this.declaredFirstPlace !== undefined) {
      return this.declaredFirstPlace === 'top';
    }
    if (this.measuredFirstPlaceOnTop !== null) {
      return this.measuredFirstPlaceOnTop;
    }

    const markers = this.highlightValues ?? [];
    // How far below each line's best place its worst place is drawn, summed.
    // Screen y grows down the page.
    let lean = 0;
    for (let row = 0; row < markers.length; row++) {
      const ranks = this.lineValues[row] ?? [];
      let best = -1;
      let worst = -1;
      ranks.forEach((rank, col) => {
        if (!isMeasured(rank) || markers[row][col] === undefined) {
          return;
        }
        if (best === -1 || rank < ranks[best]) {
          best = col;
        }
        if (worst === -1 || rank > ranks[worst]) {
          worst = col;
        }
      });
      if (best === -1 || ranks[best] === ranks[worst]) {
        continue;
      }
      const ofBest = markerCentreY(markers[row][best]);
      const ofWorst = markerCentreY(markers[row][worst]);
      if (ofBest === null || ofWorst === null) {
        continue;
      }
      if (Number.isNaN(ofBest) || Number.isNaN(ofWorst)) {
        // Not laid out yet: answer as the line would, and measure again on
        // the next key rather than keep an answer read from nothing.
        return false;
      }
      lean += ofWorst - ofBest;
    }
    if (lean === 0) {
      // No evidence either way is not an answer: keep the line's rule for
      // this key and measure again on the next.
      return false;
    }
    this.measuredFirstPlaceOnTop = lean > 0;
    if (this.measuredFirstPlaceOnTop) {
      askForFirstPlace(this.id);
    }
    return this.measuredFirstPlaceOnTop;
  }

  /**
   * The best and the worst place the current competitor held, for `]`, `[`
   * and the Go To dialog, and whatever else the line offers, such as its
   * crossings.
   *
   * A line's maximum is its largest value, which on a rank axis is the worst
   * place: the lowest note, and on a chart with first place at the top the
   * one drawn lowest. So `]` landed on last place and `[` on first. The
   * pitch makes first place the highest note whichever way the chart is
   * drawn, and so does this: the best place is the maximum, the worst the
   * minimum, and every period the competitor held either is offered.
   *
   * @returns The best places, the worst places, then the line's other targets
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    // The line's own extremes are replaced; anything else it offers, such as
    // its crossings, is kept.
    const others = super.getExtremaTargets().filter(target => target.type !== 'max' && target.type !== 'min');
    const ranks = this.lineValues[this.row] ?? [];
    const measured = ranks.filter(isMeasured);
    if (measured.length === 0) {
      return others;
    }

    const heldAt = (rank: number, type: 'max' | 'min', name: string): ExtremaTarget[] =>
      ranks.flatMap((held, col) => {
        const point = this.points[this.row][col];
        return held === rank && point !== undefined
          ? [{
              ...extremumAt(name, point.x),
              value: rank,
              pointIndex: col,
              segment: 'line',
              type,
              navigationType: 'point' as const,
              xValue: point.x,
            }]
          : [];
      });

    return [
      ...heldAt(MathUtil.safeMin(measured), 'max', t('model.extremaBestRank')),
      ...heldAt(MathUtil.safeMax(measured), 'min', t('model.extremaWorstRank')),
      ...others,
    ];
  }

  /**
   * Offers the two rank-change filters, when the chart has anything to filter.
   *
   * A chart with one period holds no moves at all, and offering a rotor unit
   * that can never find anything is worse than not offering it: the reader
   * cycles onto a mode whose only possible answer is "none found".
   *
   * @returns The rank-change rotor units, or none
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    return this.rotorUnits;
  }

  /**
   * Jumps to the next period where this competitor gained or lost places.
   *
   * Filtering runs along the period axis within the current competitor, which
   * is the question the filter answers -- "when did *this* team move?" The
   * rotor service handles up/down itself and only dispatches left/right here.
   *
   * @param key - Which direction of move to find ('gained' or 'lost')
   * @param direction - Which way along the periods to search
   * @returns True if a matching period was found and moved to
   */
  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right',
  ): boolean {
    const row = this.moves[this.row];
    if (row === undefined) {
      this.notifyRotorBounds();
      return false;
    }

    const step = direction === 'right' ? 1 : -1;
    for (let col = this.col + step; col >= 0 && col < row.length; col += step) {
      const move = row[col];
      if (move === undefined || move === 0) {
        continue;
      }
      if ((key === 'gained' && move > 0) || (key === 'lost' && move < 0)) {
        this.moveToIndex(this.row, col);
        return true;
      }
    }

    this.notifyRotorBounds();
    return false;
  }

  /**
   * A competitor is ranked by the places it gained from first period to
   * last, counted up as it climbs, though its rank counts down.
   *
   * @returns The measures
   */
  protected override listedMeasures(): ListedMeasure[] {
    return [{ id: 'places-gained', label: t('model.asidePlacesGained'), of: ({ row }) => -this.changeOver(row) }];
  }

  /**
   * First place first: a rank counts down as it gets better.
   *
   * @returns Both ways, the lowest first
   */
  protected override get listedDirections(): readonly ('ascending' | 'descending')[] {
    return ['ascending', 'descending'];
  }
}
