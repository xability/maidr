import type { MaidrLayer } from '@type/grammar';
import type { AudioState, DescriptionState, TextState, TraceState } from '@type/state';
import type { ListedMeasure } from '@util/objectList';
import { Orientation } from '@type/grammar';
import { defaultFormat, percentText } from '@util/format';
import { t } from '@util/i18n';
import { counter, objectDetail } from '@util/objectList';
import { BarTrace, isMeasured, missingText } from './bar';

/**
 * Formats a fraction as a percentage, to one decimal place.
 *
 * One decimal because a funnel's interesting numbers are often small: a stage
 * converting at 0.4% and one converting at 0.9% are more than twice apart, and
 * rounding both to "0%" would report them as identical.
 *
 * @param fraction - A fraction, where 1 is everything
 * @returns The percentage, as text
 */
function asPercent(fraction: number): string {
  return percentText(fraction * 100, 1);
}

/**
 * Trace implementation for funnel charts -- a population shrinking across
 * ordered stages.
 *
 * Structurally a bar chart whose order is meaningful, so navigation, braille
 * and highlighting transfer. What is different is that **the number a reader
 * wants is not the one the chart plots.** A funnel is read for its drop-offs:
 * which stage loses people, and how badly. That is a ratio between adjacent
 * bars, and a listener cannot take a ratio by ear from two heights heard one
 * at a time.
 *
 * So the pitch carries the **retention** -- what fraction of the previous
 * stage survived -- rather than the count. On a raw scale the worst stage in a
 * funnel is routinely not the biggest fall: going from 10,000 to 2,400 drops
 * three quarters of the range and keeps 24%, while 2,300 to 100 drops only a
 * fifth of the range and keeps **4%**. The second is the catastrophe and the
 * first is the ordinary top of a funnel, and a reader listening to absolute
 * heights hears them the other way round.
 *
 * The count is not lost -- it is announced, alongside the retention and the
 * share of the population that entered. Ratios are what the ear is given,
 * because ratios are what it cannot compute.
 */
export class FunnelTrace extends BarTrace {
  /** Each stage's count, in the order the funnel is walked. */
  private readonly counts: number[];

  /**
   * What fraction of the previous stage reached each one.
   *
   * The first stage is 1: nothing converted into it, and it kept all of
   * itself. That is an artifact of there being no previous stage rather than a
   * measurement, which is why the announcement says "first stage" there
   * instead of "100% retained" -- a reader told the latter would hear a
   * perfect conversion the chart never claimed.
   */
  private readonly retention: number[];

  /** What fraction of the first stage reached each one. */
  private readonly share: number[];

  /**
   * Creates a new funnel trace.
   *
   * @param layer - The MAIDR layer carrying the stages
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    this.counts = this.barValues[0] ?? [];

    const entered = this.counts[0];
    this.share = this.counts.map(count =>
      FunnelTrace.ratio(count, entered));
    this.retention = this.counts.map((count, stage) =>
      (stage === 0 ? 1 : FunnelTrace.ratio(count, this.counts[stage - 1])));
  }

  /**
   * One count against another, guarded.
   *
   * A stage that measured nothing has no ratio to report, and a stage
   * following an empty one has nothing to be a fraction of -- dividing would
   * hand the audio a non-finite frequency and the announcement an infinity.
   * Both answer `NaN`, which is how this codebase already says a value is
   * absent: the pitch sounds it as a gap and the text reads it as "missing".
   *
   * @param count - The stage's own count
   * @param against - The count it is measured against
   * @returns The fraction, or NaN when there is none
   */
  private static ratio(count: number, against: number): number {
    if (!isMeasured(count) || !isMeasured(against) || against === 0) {
      return Number.NaN;
    }
    return count / against;
  }

  protected override get audio(): AudioState {
    const base = super.audio;

    // Zero to one, and the retention against it. The parent pitches the count
    // against the chart's own range, where the top of a funnel dominates and
    // every later stage is squeezed into the bottom of the register -- so the
    // stages a reader is listening for are the ones the scale flattens.
    return {
      ...base,
      freq: { min: 0, max: 1, raw: this.retention[this.col] },
    };
  }

  protected override get text(): TextState {
    const base = super.text;
    const stage = this.col;

    if (stage === 0) {
      // The entry stage carries neither. Nothing converted into it, so a
      // retention would report a conversion the chart never claimed; and it
      // IS the population that entered, so "Entered is 10000, 100.0% of it"
      // says the same number twice and calls one of them a share.
      //
      // Saying nothing is also the signal: every other stage announces a
      // retention, so the stage that does not is the one the funnel starts
      // at. The description names it too, for a reader who arrived by rotor
      // rather than by walking.
      return base;
    }

    const retention = this.retention[stage];
    const share = this.share[stage];

    return {
      ...base,
      // What fraction of the previous stage got here. When there is no ratio
      // -- this stage or the one before it measured nothing -- the NaN goes
      // through as a number rather than formatted: a non-finite number is
      // what `TextService` reads as "missing", while the string "NaN%" is a
      // value like any other and would be announced as one.
      z: {
        label: t('model.asideRetained'),
        value: isMeasured(retention) ? asPercent(retention) : retention,
      },
      // The population that entered, with this stage's share of it. Renders as
      // ", Entered is 10000, 24.0% of it" -- the cumulative view, which the
      // per-stage retention does not give and which a reader would otherwise
      // have to multiply out across every stage they had passed. Without a
      // measured share the clause is dropped, as `AreaTrace` drops it:
      // "NaN% of it" claims a fraction of a population that was never counted.
      stack: {
        label: t('model.asideEntered'),
        value: this.counts[0],
        share: isMeasured(share) ? share : undefined,
      },
    };
  }

  /**
   * What a stage is called.
   *
   * Which field holds the name depends on how the funnel is drawn: a
   * horizontal bar layer carries its magnitude on `x` and its category on
   * `y`, and a funnel is drawn top to bottom at least as often as left to
   * right. The parent's `text` getter already resolves this for the
   * announcement; the description is the other place a stage is named, and it
   * has to resolve it the same way or it reports the **count** where the
   * name belongs -- in the one summary a reader consults precisely to find
   * out where the funnel starts and where it breaks.
   *
   * @param stage - Which stage
   * @returns Its name, or undefined when the stage does not exist
   */
  private stageNameAt(stage: number): number | string | undefined {
    const point = this.points[0]?.[stage];
    if (point === undefined) {
      return undefined;
    }
    return this.orientation === Orientation.VERTICAL ? point.x : point.y;
  }

  public override get description(): DescriptionState {
    const base = super.description;
    // The parent names its marks by type, so a funnel's counts and its gap
    // stat both say "stages" without this having to rewrite either.
    const stats = [...base.stats];

    const entry = this.stageNameAt(0);
    if (entry !== undefined) {
      stats.push({
        // With the population it counted. 'Overall conversion' a line below is
        // a fraction of exactly this number, and the summary named the stage
        // but declined to state the denominator -- which a reader who opened
        // the dialog from the rotor has never heard announced either.
        label: t('model.statEntryStage'),
        // The count goes through `defaultFormat` because it is interpolated
        // into a string, which `DescriptionService` takes for display text and
        // leaves alone -- so a stage counted at `3333.3333333333335` reached
        // the dialog at seventeen digits beside the `3333.33` the
        // announcement speaks for the same number.
        value: isMeasured(this.counts[0])
          ? t('model.funnelEntryWithCount', {
              stage: entry,
              count: defaultFormat(this.counts[0]),
            })
          : `${entry}`,
      });
    }

    if (this.counts.length > 1) {
      const overall = this.share[this.share.length - 1];
      const exit = this.stageNameAt(this.counts.length - 1);
      if (Number.isFinite(overall)) {
        stats.push({
          label: t('model.statOverallConversion'),
          // Both endpoints, where they are known. The stat named where the
          // funnel starts and left what the percentage converted *into*
          // implicit, so a reader had to walk to the end to find out.
          value: entry !== undefined && exit !== undefined
            ? t('model.funnelConversionRange', {
                share: asPercent(overall),
                from: entry,
                to: exit,
              })
            : asPercent(overall),
        });
      }

      const worst = this.worstStage();
      if (worst !== null) {
        // The finding. A funnel is drawn to locate the stage that loses
        // people, and it is the one thing a reader cannot assemble from a
        // sequence of counts without dividing each by the one before it.
        stats.push({
          label: t('model.statSteepestDrop'),
          value: t('model.funnelStageRetained', {
            stage: this.stageNameAt(worst),
            share: asPercent(this.retention[worst]),
          }),
        });
      }
    }

    return { ...base, stats, dataTable: this.stageTable(base.dataTable) };
  }

  /**
   * The parent's table of counts, widened with the two ratios per stage.
   *
   * The counts alone force on a reader exactly the division this trace exists
   * to spare them, and the table is the one surface where stages can be
   * compared side by side rather than heard one at a time. Both numbers are
   * already in hand, announced on every stage but the first.
   *
   * The entry stage's retention says so rather than reading 100%: nothing
   * converted into it, which is the same silence the announcement keeps
   * there. Its share is left as the 100% it really is -- in a column read
   * down, the row everything else is a fraction of belongs in it.
   *
   * @param base - The stage names and counts, as the parent built them
   * @returns The same rows with a retention and a share on each
   */
  private stageTable(
    base: DescriptionState['dataTable'],
  ): DescriptionState['dataTable'] {
    return {
      headers: [...base.headers, t('model.asideRetained'), t('model.tableShareOfEntry')],
      // The stage name and its count keep the axes the parent gave them. The
      // two ratios are computed here out of the counts, so the funnel never
      // declared an axis for them -- and a layer that formats its counts as
      // currency must not print "$24.0%" over a share it never plotted.
      columnAxes: base.columnAxes && [...base.columnAxes, undefined, undefined],
      rows: base.rows.map((row, stage) => [
        ...row,
        stage === 0 ? t('model.funnelEntryStageCell') : this.asRatioCell(this.retention[stage]),
        this.asRatioCell(this.share[stage]),
      ]),
    };
  }

  /**
   * One ratio as a table cell.
   *
   * A stage with no ratio to report reads as the word the announcement uses
   * for it, not as the blank the dialog would make of a `NaN` -- a blank cell
   * and a cell nobody filled in read the same way to a screen reader walking
   * the table.
   *
   * @param ratio - The fraction, `NaN` when there is none
   * @returns The percentage, or the word for an absent one
   */
  private asRatioCell(ratio: number): string {
    return isMeasured(ratio) ? asPercent(ratio) : missingText();
  }

  /**
   * The stage that kept the smallest share of the one before it.
   *
   * Skips the first, which has no previous stage to have lost anyone from.
   *
   * @returns The stage index, or null when no stage has a measured retention
   */
  private worstStage(): number | null {
    let worst: number | null = null;
    for (let stage = 1; stage < this.retention.length; stage++) {
      if (!Number.isFinite(this.retention[stage])) {
        continue;
      }
      if (worst === null || this.retention[stage] < this.retention[worst]) {
        worst = stage;
      }
    }
    return worst;
  }

  public override get state(): TraceState {
    const base = super.state;
    if (base.empty) {
      return base;
    }

    return { ...base, plotType: this.spokenPlotType(t('model.plotTypeFunnel')) };
  }

  protected override listedCount(): (count: number) => string {
    return counter('model.objectStagesOne', 'model.objectStagesMany');
  }

  /**
   * What fraction of the stage before got this far, which the entry stage has
   * none of.
   *
   * @param col - Which stage
   * @returns The detail, or undefined where there is no fraction
   */
  protected override listedDetail(col: number): string | undefined {
    const retention = this.retention[col];
    return col === 0 || !isMeasured(retention)
      ? undefined
      : objectDetail(t('model.asideRetained'), asPercent(retention));
  }

  /**
   * The stages by how much of the one before they kept, so the worst drop is
   * one key away.
   *
   * @returns The measure
   */
  protected override listedMeasures(): ListedMeasure[] {
    return [{
      id: 'retained',
      label: t('model.asideRetained'),
      spoken: true,
      directions: ['ascending', 'descending'],
      of: ({ col }) => (col === 0 ? Number.NaN : this.retention[col]),
    }];
  }
}
