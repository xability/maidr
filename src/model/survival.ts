import type { MaidrLayer, SurvivalPoint } from '@type/grammar';
import type { MovableDirection } from '@type/movable';
import type { DescriptionState, TextState, TraceState } from '@type/state';
import type { RotorFilterUnit } from './abstract';
import { defaultFormat, listSeparator } from '@util/format';
import { t } from '@util/i18n';
import { StepTrace } from './step';

/** The rotor unit's key, which the trace recognises a move request by. */
const CENSOR_ROTOR_KEY = 'censored';

/**
 * Rotor unit that restricts navigation to the censored times.
 *
 * Built per call for the reason the step chart's is: its words are
 * translated, and the trace outlives a language change.
 *
 * @returns The unit, named in the active language
 */
function censorRotorUnit(): RotorFilterUnit {
  return {
    key: CENSOR_ROTOR_KEY,
    label: t('model.rotorUnitCensored'),
    noun: t('model.rotorNounCensoredTimes'),
  };
}

/**
 * How a censored time announces itself.
 *
 * @returns The section name in the active language
 */
function censoredSection(): string {
  return t('model.sectionCensored');
}

/**
 * Trace implementation for Kaplan-Meier survival curves.
 *
 * The curve is a step function -- survival holds until an event drops it --
 * so {@link StepTrace} covers the shape, the navigation and the sonification
 * unchanged. What a survival figure carries that a step chart does not is two
 * things, and both are what the figure is actually read for.
 *
 * **Median survival is the number most readers came for.** It is the time at
 * which the curve first reaches half, and it is the single figure a survival
 * analysis is quoted by. A reader without it has to walk the curve holding
 * every probability in mind until one crosses 0.5 -- and on a curve that
 * never gets there, has to walk the whole thing to learn that no median
 * exists, which is itself a result worth stating outright.
 *
 * **Censoring is not an event.** A censored time is a subject who left the
 * study without the event happening; the curve does not step there. It is
 * drawn as a tick precisely because it changes not the estimate but how much
 * of the estimate is still supported by data -- a flat tail backed by two
 * hundred subjects and one backed by three look identical and mean entirely
 * different things. A reader who cannot tell them apart is reading the wrong
 * chart.
 *
 * The risk table printed under the axis is deliberately out of scope. It is
 * a second set of numbers on a second axis, which the issue that asked for
 * this correctly describes as a companion layer rather than something to fold
 * into the curve.
 */
export class SurvivalTrace extends StepTrace {
  private readonly survivalPoints: SurvivalPoint[][];

  /**
   * Column indices, per arm, at which a subject was censored. Computed once,
   * because the rotor service asks twice per keystroke and the data is fixed
   * at construction -- the candlestick's reasoning.
   */
  private readonly censoredIndices: number[][];

  /**
   * The time a run of Up and Down presses is compared at, and the cell the
   * last of them landed on. See {@link SurvivalTrace.moveOnce}.
   */
  private verticalAnchor: { time: number; row: number; col: number } | null = null;

  /**
   * Raised while an Up or Down is moving the cursor, so the accessors below
   * can tell that move from every other one.
   */
  private movingVertically = false;

  /**
   * Creates a new survival trace.
   *
   * @param layer - The MAIDR layer carrying one curve per arm
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    this.survivalPoints = layer.data as SurvivalPoint[][];
    this.censoredIndices = this.survivalPoints.map((arm) => {
      const indices = new Array<number>();
      for (let col = 0; col < arm.length; col++) {
        if (arm[col].censored === true) {
          indices.push(col);
        }
      }
      return indices;
    });
  }

  public override get state(): TraceState {
    const base = super.state;
    // StepTrace forces `plotType` to 'step' so a step chart does not announce
    // itself by its raw layer type. A survival curve is a step chart, but it
    // is not *a* step chart to a reader, and the type is one of the few places
    // they learn what they are looking at.
    return base.empty ? base : { ...base, plotType: this.spokenPlotType(t('model.plotTypeSurvival')) };
  }

  protected override get text(): TextState {
    const base = super.text;
    const point = this.survivalPoints[this.row]?.[this.col];
    if (point === undefined) {
      return base;
    }

    const state: TextState = { ...base };

    if (point.censored === true) {
      // The curve does not step here, so nothing else in the announcement
      // distinguishes this time from the one before it.
      state.section = censoredSection();
    }

    // The band travels as the `interval` the line trace already read off
    // `yMin`/`yMax`: the text service speaks it after the estimate. Setting
    // `crossRange` from the same bounds would *replace* the estimate with the
    // band, so the survival probability -- the number the curve is read
    // for -- would never be spoken, and the band would be read twice.
    return state;
  }

  /**
   * Offers the censored times when the chart has any.
   *
   * A survival curve routinely carries hundreds of times, most of them
   * uneventful. Censoring is sparse and consequential, so jumping between
   * censored times is navigation this chart calls for -- and a mode whose
   * only possible answer is "none found" is worse than not offering it, so
   * it is withheld on a curve where nobody was censored.
   *
   * @returns The censored unit and whatever the step chart already offers
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const inherited = super.getRotorFilterUnits();
    const hasCensored = this.censoredIndices.some(indices => indices.length > 0);
    return hasCensored ? [...inherited, censorRotorUnit()] : inherited;
  }

  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right',
  ): boolean {
    if (key !== CENSOR_ROTOR_KEY) {
      return super.moveToRotorFilter(key, direction);
    }

    if (this.isInitialEntry) {
      this.enterTrace();
    }

    const indices = this.censoredIndices[this.row] ?? [];
    let target: number | undefined;
    if (direction === 'right') {
      target = indices.find(index => index > this.col);
    } else {
      for (let i = indices.length - 1; i >= 0; i--) {
        if (indices[i] < this.col) {
          target = indices[i];
          break;
        }
      }
    }

    if (target === undefined) {
      this.notifyRotorBounds();
      return false;
    }

    this.col = target;
    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Moves along the curve, or to the arm above or below.
   *
   * An Up or Down lands on the step the target arm is at *at the reader's
   * time*, which is often an earlier time than the one they left (see
   * {@link SurvivalTrace.findVerticalTarget}). Compared afresh from there,
   * Up then Down would not come back: from day 11, the arm above is at its
   * day-5 step, and the arm below *that* at its day-0 step, so each press
   * walked the reader back towards the origin. So a run of vertical moves
   * keeps comparing at the time it started from, for as long as the cursor
   * stays on the cell the last one landed on and has made no other move; any
   * other move -- along the curve, a rotor jump, a jump to a value, even one
   * that comes back to the same cell -- forgets it, and the next Up or Down
   * starts from wherever the reader now is.
   *
   * @param direction - The direction to move
   * @returns Whether the cursor moved
   */
  public override moveOnce(direction: MovableDirection): boolean {
    const vertical = direction === 'UPWARD' || direction === 'DOWNWARD';
    if (!vertical) {
      this.verticalAnchor = null;
    }
    const time = vertical && !this.isInitialEntry ? this.referenceTime() : null;
    this.movingVertically = vertical;
    let moved: boolean;
    try {
      moved = super.moveOnce(direction);
    } finally {
      this.movingVertically = false;
    }
    if (vertical && moved && time !== null) {
      this.verticalAnchor = { time, row: this.row, col: this.col };
    }
    return moved;
  }

  // The anchor belongs to the cell an Up or Down landed on *by* that move.
  // Matching the cell alone is not enough: Left then Right comes back to the
  // same cell, and the next Down would still compare at the time the run
  // started from. So every other way the cursor is moved drops it -- the
  // accessors every assignment in this lineage goes through (along the curve,
  // the rotors, extrema, a jump to a value), and the two moves the base class
  // makes on the movable directly.

  public override get row(): number {
    return this.movable.row;
  }

  public override set row(value: number) {
    this.dropVerticalAnchor();
    this.movable.row = value;
  }

  public override get col(): number {
    return this.movable.col;
  }

  public override set col(value: number) {
    this.dropVerticalAnchor();
    this.movable.col = value;
  }

  public override moveToExtreme(direction: MovableDirection): boolean {
    this.verticalAnchor = null;
    return super.moveToExtreme(direction);
  }

  public override moveToIndex(row: number, col: number): boolean {
    this.verticalAnchor = null;
    return super.moveToIndex(row, col);
  }

  protected override enterTrace(): void {
    this.verticalAnchor = null;
    super.enterTrace();
  }

  /** Forgets the time a run of vertical moves started from, unless one is moving. */
  private dropVerticalAnchor(): void {
    if (!this.movingVertically) {
      this.verticalAnchor = null;
    }
  }

  /**
   * Where an Up or Down lands: the arm whose curve is nearest above or below
   * the cursor's at the cursor's time, on the step it is at then.
   *
   * The line asks every other series for a point at exactly the cursor's x.
   * Arms of a survival fit have none to offer: each is sampled at its own
   * event and censoring times, so r-maidr's `survfit(... ~ sex)` strata share
   * only the origin, and every Up and Down past it announced that there was
   * no more data (#1433). A survival curve has a value at every time it
   * spans, though -- the one carried forward from its last step -- and that
   * is the value the figure draws there and the one a reader comparing arms
   * means. So each arm is read at the cursor's time as a step function and
   * the reader is put on the step it is at: its estimate is the one compared,
   * so what is announced is what decided the move. An arm whose follow-up
   * ends before that time is read at its last step, and one that starts
   * after it at its first, so an arm drawn on the chart is never a dead end.
   *
   * Arms level with the cursor are stacked in series order, the later above,
   * as the line stacks them, so the shared origin every arm starts at is
   * still walked one arm at a time.
   *
   * @param direction - UPWARD for the nearest arm above, DOWNWARD for the nearest below
   * @returns The arm and time to move to, or null when no arm lies that way
   */
  protected override findVerticalTarget(
    direction: 'UPWARD' | 'DOWNWARD',
  ): { row: number; col: number } | null {
    const time = this.referenceTime();
    const cursor = this.survivalPoints[this.row]?.[this.col]?.y;
    if (time === null || cursor === null || cursor === undefined
      || !Number.isFinite(cursor)) {
      // A categorical time cannot be read along, and a gap is level with
      // nothing: the line's own rule answers both.
      return super.findVerticalTarget(direction);
    }

    const candidates: { row: number; col: number; y: number }[] = [];
    for (let row = 0; row < this.survivalPoints.length; row++) {
      if (row === this.row) {
        continue;
      }
      const col = SurvivalTrace.stepAt(this.survivalPoints[row], time);
      if (col !== null) {
        candidates.push({ row, col, y: this.survivalPoints[row][col].y as number });
      }
    }

    // Compared as the line compares its series, so two estimates that differ
    // by float noise are level and walked in series order.
    const best = this.nearestInColumn(direction, cursor, candidates);
    return best === null ? null : { row: best.row, col: best.col };
  }

  /**
   * The time vertical moves are compared at: the time a run of them started
   * from while the cursor is still where the last one put it, and the
   * cursor's own time otherwise.
   *
   * @returns The time, or null when the cursor's x is not a number
   */
  private referenceTime(): number | null {
    const anchor = this.verticalAnchor;
    if (anchor !== null && anchor.row === this.row && anchor.col === this.col) {
      return anchor.time;
    }
    const x = Number(this.survivalPoints[this.row]?.[this.col]?.x);
    return Number.isFinite(x) ? x : null;
  }

  /**
   * The point of an arm a time falls on: its last measured point at or
   * before the time, the step the curve holds there, or its first measured
   * point when the arm starts later.
   *
   * @param arm - The arm's points
   * @param time - The time to read it at
   * @returns The point's column, or null when the arm has no measured point
   */
  private static stepAt(arm: readonly SurvivalPoint[], time: number): number | null {
    let held: { col: number; x: number } | null = null;
    let first: { col: number; x: number } | null = null;
    for (let col = 0; col < arm.length; col++) {
      const x = Number(arm[col].x);
      const y = arm[col].y;
      if (!Number.isFinite(x) || y === null || !Number.isFinite(y)) {
        continue;
      }
      if (x <= time && (held === null || x >= held.x)) {
        held = { col, x };
      }
      if (first === null || x < first.x) {
        first = { col, x };
      }
    }
    return (held ?? first)?.col ?? null;
  }

  protected override get groupFallbackLabel(): string {
    return t('model.nounArm');
  }

  /**
   * The vocabulary the description dialog is rendered with.
   *
   * Inherited, a survival figure opened "Number of lines: 2, Points per line:
   * 5, Line names: Control, Treatment" with a data-table column headed `Line`,
   * and then named the same two curves `Control` and `Treatment` again -- or,
   * on a layer authoring no z, `Arm 1` and `Arm 2` -- in the statistics
   * directly below. Two nouns for one referent in one dialog, and `Line` is
   * the wrong one for a clinical figure in the part of it a reader consults
   * most. The same override {@link ContourTrace} makes, for the same reason.
   *
   * The column noun is also what the inherited resolver builds a positional
   * name from ({@link LineTrace.groupNameAt}), so an unnamed curve is `Arm 2`
   * here and `Arm 2` in every statistic below, and the two cannot drift.
   *
   * @returns The four labels the description uses
   */
  protected override get seriesLabels(): {
    count: string;
    perSeries: string;
    names: string;
    column: string;
  } {
    return {
      count: t('model.statNumberOfArms'),
      perSeries: t('model.statTimesPerArm'),
      names: t('model.statArmNames'),
      column: t('model.nounArm'),
    };
  }

  public override get description(): DescriptionState {
    const base = super.description;
    const stats = [...base.stats];

    const medians = this.survivalPoints.map((_, arm) => ({
      arm,
      median: this.medianSurvivalOf(arm),
    }));
    // Named as *not reached* rather than omitted when the curve never falls to
    // half. "No median" is a finding -- more than half the subjects were still
    // alive at the end of follow-up -- and leaving the arm out of the list
    // would read as a chart that forgot it.
    const reads = (median: number | string | null): number | string =>
      median === null ? t('model.survivalNotReached') : median;

    // Withheld on a layer carrying no curve at all, where `join` answers with
    // the empty string and the dialog blanks it -- leaving the label standing
    // over nothing, which reads as a median the figure failed to compute
    // rather than as a figure with no arm to compute one for. The two
    // statistics below are already silent on the same grounds.
    if (medians.length > 0) {
      stats.push({
        label: t('model.statMedianSurvival'),
        // Per arm on a comparison, and bare on a single curve. Prefixed there
        // too, a lone curve authoring no name was told its median belonged to
        // "Arm 1" -- a name nothing else in the figure uses, and one that
        // implies a second arm the reader can go looking for. Every sibling
        // gates its per-series naming on there being more than one series.
        value: medians.length === 1
          ? reads(medians[0].median)
          : medians
              .map(({ arm, median }) => t('model.armWithValue', {
                arm: this.groupNameAt(arm),
                value: reads(median),
              }))
              .join(listSeparator()),
      });
    }

    const censored = this.censoredIndices.reduce(
      (total, indices) => total + indices.length,
      0,
    );
    if (censored > 0) {
      // How much of the curve rests on subjects who left rather than on
      // events. A tail carrying many censored times is a tail to read
      // cautiously, and nothing else in the chart says so.
      //
      // Split by arm on a comparison, because the argument this class exists
      // to serve is comparative: fourteen censored times split 13 to 1 and
      // split 7 to 7 say entirely different things about which tail to trust,
      // and one summed figure answers neither. It is also the shape the
      // censored-time rotor walks -- it steps through the current arm alone,
      // so a reader on `Treatment` counting one could not reconcile it with a
      // total across both.
      stats.push({
        label: t('model.statCensoredTimes'),
        value: this.censoredIndices.length > 1
          ? this.censoredIndices
              .map((indices, arm) => t('model.armWithValue', {
                arm: this.groupNameAt(arm),
                value: indices.length,
              }))
              .join(', ')
          : censored,
      });
    }

    const separation = this.separationAtEnd();
    if (separation !== null) {
      // Whether the arms end apart, which is what a two-arm survival figure
      // is drawn to show and what a reader cannot assemble by ear without
      // holding one curve's last value while walking the other. The time is
      // named, because it is the end of the *shorter* arm's follow-up rather
      // than the end of the chart, and a reader told only a number would
      // reasonably assume otherwise.
      //
      // So are the two arms it was measured between: the gap is a maximum over
      // every arm, so on the three-arm figure a dose comparison draws it could
      // belong to any of three pairs. Omitted when the arms are level, where
      // there is no "above" to report.
      const between = separation.high === separation.low
        ? ''
        : t('model.survivalSeparationBetween', {
            high: this.groupNameAt(separation.high),
            low: this.groupNameAt(separation.low),
          });
      //
      // Composed here, so rounded here: the description service rounds a bare
      // number and passes a string through, and the gap -- a difference of
      // two full-precision estimates -- read "0.0475005732199" beside stats
      // rounded to two decimals. The time reads as the x axis reads it.
      stats.push({
        label: t('model.statSeparationAtEnd'),
        value: t('model.survivalSeparation', {
          gap: defaultFormat(separation.gap),
          at: (this.authoredFormat('x') ?? defaultFormat)(separation.at),
          between,
        }),
      });
    }

    // The fact this class exists to convey, in the one place a reader reviews
    // the whole curve at once. It is announced as a section while navigating
    // and counted in the statistics above, but the inherited table -- times,
    // estimates and the arm -- has nowhere to say that a time was a subject
    // leaving rather than an event, which is exactly the distinction between
    // a tail backed by two hundred subjects and one backed by three.
    //
    // Appended to the inherited rows rather than rebuilt from the points, so
    // the ordinal labels, the blank cells for a gap and the row cap all still
    // apply; the rows are `points.flat()` in order, so the flat index lines up
    // and a truncated table keeps its prefix.
    const hasCensored = this.censoredIndices.some(indices => indices.length > 0);
    if (!hasCensored) {
      return { ...base, stats };
    }

    const flags = this.survivalPoints
      .flat()
      // Blank rather than "no", so the column can be scanned for the times
      // that carry something.
      .map(point => (point.censored === true ? censoredSection() : ''));
    return {
      ...base,
      stats,
      dataTable: {
        headers: [...base.dataTable.headers, t('model.tableCensored')],
        // The step chart's columns keep their axes; the flag is a mark on a
        // time rather than a reading taken on an axis, so it sits on none and
        // is left to the dialog's own rendering.
        columnAxes: base.dataTable.columnAxes && [...base.dataTable.columnAxes, undefined],
        rows: base.dataTable.rows.map((row, index) => [...row, flags[index] ?? '']),
      },
    };
  }

  /**
   * The time at which an arm's survival first reaches half.
   *
   * Read forwards and taken at the first time the curve is at or below 0.5,
   * which is the convention: survival is a non-increasing step function, so
   * the first such time is the smallest time whose survival is not greater
   * than a half.
   *
   * @param arm - Which curve
   * @returns The median survival time, or null when the curve never reaches it
   */
  private medianSurvivalOf(arm: number): number | string | null {
    const curve = this.survivalPoints[arm] ?? [];
    for (const point of curve) {
      // A gap is not a crossing: the curve has no value there to compare
      // against a half. `Number.isFinite(null)` was already false.
      const survival = point.y;
      if (survival !== null && Number.isFinite(survival) && survival <= 0.5) {
        return point.x;
      }
    }
    return null;
  }

  /**
   * The gap between the highest and lowest arm at the end of shared
   * follow-up.
   *
   * The time is the earliest last-observation across the arms: past it, one
   * arm has no curve, so there is nothing to compare. Each arm's survival
   * there is read the way a step function is read -- the value carried
   * forward from its last point at or before that time -- rather than by
   * lining the arms up by index.
   *
   * Index alignment is what this did first, and it is wrong for the ordinary
   * case rather than an exotic one: independently fitted arms land on
   * different event and censoring grids, so `arm[i]` of one is simply a
   * different time from `arm[i]` of the other. It reported a gap measured
   * across two different months under a label saying it was one.
   *
   * @returns The separation, the time it was measured at and the arms it runs
   *   between, or null when there is none to report
   */
  private separationAtEnd():
    | { gap: number; at: number; high: number; low: number }
    | null {
    if (this.survivalPoints.length < 2) {
      return null;
    }

    // A time axis a survival curve can be read along has to be ordered, so a
    // categorical x is answered with silence rather than a guess.
    const lasts = this.survivalPoints.map((arm) => {
      const times = arm.map(point => Number(point.x)).filter(Number.isFinite);
      return times.length === arm.length && times.length > 0
        ? Math.max(...times)
        : null;
    });
    if (lasts.includes(null)) {
      return null;
    }

    const at = Math.min(...(lasts as number[]));
    // Carried with the arm each reading came from: the gap alone says how far
    // apart the curves end and not which of them is on top, which is the half
    // of the comparison a survival figure is drawn for.
    const atEnd = this.survivalPoints
      .map((arm, index) => ({ index, survival: SurvivalTrace.survivalAt(arm, at) }))
      .filter(
        (entry): entry is { index: number; survival: number } =>
          entry.survival !== null,
      );
    if (atEnd.length < 2) {
      return null;
    }

    const high = atEnd.reduce((a, b) => (b.survival > a.survival ? b : a));
    const low = atEnd.reduce((a, b) => (b.survival < a.survival ? b : a));
    // Trimmed, because the gap is a subtraction: 0.82 - 0.61 is
    // 0.20999999999999996 in IEEE 754, and announcing that spells out
    // sixteen digits of an artifact the chart does not contain.
    const gap = Number((high.survival - low.survival).toPrecision(12));
    return { gap, at, high: high.index, low: low.index };
  }

  /**
   * An arm's survival at a time, read as a step function.
   *
   * The curve holds its value between points, so the survival at a time is
   * the one carried forward from the last point at or before it -- which is
   * what makes two arms comparable at a time neither of them sampled.
   *
   * @param arm - The curve to read
   * @param time - The time to read it at
   * @returns The survival, or null when the curve starts after that time
   */
  private static survivalAt(arm: readonly SurvivalPoint[], time: number): number | null {
    let held: number | null = null;
    for (const point of arm) {
      const x = Number(point.x);
      if (!Number.isFinite(x) || x > time) {
        break;
      }
      if (Number.isFinite(point.y)) {
        held = point.y;
      }
    }
    return held;
  }

  /**
   * Where an arm is entered from the reader's time, as Up and Down enter it:
   * on the step it is at then. It has a value there while it is followed up,
   * the one its last step carries forward.
   *
   * @param row - The arm
   * @param x - The time the reader is at
   * @returns The column, and whether the arm has a value at that time
   */
  protected override placeIn(row: number, x: number | string | undefined): { col: number; holds: boolean } {
    const place = super.placeIn(row, x);
    const time = Number(x);
    const arm = this.survivalPoints[row];
    if (place.holds || !Number.isFinite(time)) {
      return place;
    }
    const col = SurvivalTrace.stepAt(arm, time);
    return col === null
      ? place
      : { col, holds: Number(arm[col].x) <= time && arm.some(point => Number(point.x) >= time) };
  }
}
