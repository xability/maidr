import type { AxisFormat, FormatFunction, FormatType, HeatmapData, HistogramPoint, MaidrLayer, SegmentedPoint } from '@type/grammar';
import type { AxisType } from '@type/state';
import { Orientation, TraceType } from '@type/grammar';
import { heatmapBins, segmentedBin } from '@util/binEdges';
import { DEFAULT_LOCALE, speakingLocale, t } from '@util/i18n';
import { resolveOrientation } from '@util/orientation';

/**
 * Value type that can be formatted - single value or array of values.
 */
export type FormattableValue = number | string | (number | string)[];

/**
 * Decimal places the default format keeps for a fractional number. Matches the
 * precision the Go To Extrema dialog already displays values at.
 */
const DEFAULT_MAX_DECIMALS = 2;

/**
 * Significant digits a fractional number smaller than
 * {@link SIGNIFICANT_DIGITS_BELOW} reads with.
 */
const DEFAULT_SIGNIFICANT_DIGITS = 3;

/**
 * The size below which a fractional number reads with
 * {@link DEFAULT_SIGNIFICANT_DIGITS} significant digits rather than
 * {@link DEFAULT_MAX_DECIMALS} decimals.
 *
 * Two decimals leave a value from 0.005 to 0.1 one significant digit or two,
 * and below 0.005 none, so the precision used to jump there: on a density
 * curve, neighbouring samples of 0.0050 and 0.0052 read "0.005" and "0.01",
 * twice apart, and a peak of 0.0366 read "0.04". From 0.1 up, two decimals
 * keep at least two significant digits.
 */
const SIGNIFICANT_DIGITS_BELOW = 0.1;

/**
 * Smallest magnitude the default format groups into thousands. A four-digit
 * number is left alone so that a year on a numeric axis reads `2024`, not
 * `2,024`; a screen reader speaks `1234` and `1,234` the same way anyway.
 */
const DEFAULT_GROUPING_THRESHOLD = 10_000;

/**
 * The decimals each format type reads with when it declares none, for the
 * types that have decimals at all: a date has none.
 */
const TYPE_DECIMALS = {
  currency: 2,
  percent: 1,
  fixed: 2,
  number: 0,
  scientific: 2,
} as const;

/** A format type that reads with a number of decimals. */
type DecimalFormatType = keyof typeof TYPE_DECIMALS;

/**
 * A date written without a time of day: `2023`, `2023-01` or `2023-01-15`, or
 * the same with a signed six-digit year. These are the strings ECMAScript
 * parses as UTC; a date with a time of day and no offset is local time.
 */
const DATE_ONLY = /^(?:\d{4}|[+-]\d{6})(?:-\d{2}(?:-\d{2})?)?$/;

/**
 * The most decimals {@link FormatUtil.separating} gives a format: the most
 * `Intl.NumberFormat` takes in every engine.
 */
const MAX_SEPARATING_DECIMALS = 20;

/**
 * Whether a format type reads with a number of decimals.
 *
 * @param type - The type a format declares, if any
 * @returns True for a currency, percent, fixed, number or scientific format
 */
function hasDecimals(type: FormatType | undefined): type is DecimalFormatType {
  return type !== undefined && Object.hasOwn(TYPE_DECIMALS, type);
}

/**
 * Puts a comma between every third digit of a number's integer part:
 * `1234567.89` -> `1,234,567.89`.
 *
 * A long run of digits is the hardest thing in an announcement to follow by
 * ear -- several screen readers fall back to reading it digit by digit -- and
 * with the commas one reads it as "one million, two hundred thirty-four
 * thousand ...". Exponent notation (`1e+21`) and anything below
 * {@link DEFAULT_GROUPING_THRESHOLD} come back unchanged.
 *
 * @param value - The number the text was produced from
 * @param text - The number as already rounded and stringified
 * @returns The text with its integer part grouped
 */
function groupThousands(value: number, text: string): string {
  if (Math.abs(value) < DEFAULT_GROUPING_THRESHOLD || /e/i.test(text)) {
    return text;
  }
  const [integer, fraction] = text.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** Language tags `Intl` accepted. */
const acceptedTags = new Set<string>();

/** Language tags `Intl` refused, each warned about once. */
const refusedTags = new Set<string>();

/**
 * A language tag to write in, or English where `Intl` does not accept it,
 * which it would otherwise throw on in the middle of a reading.
 *
 * @param locale - A language tag
 * @returns The tag, or {@link DEFAULT_LOCALE}
 */
function acceptedLocale(locale: string): string {
  if (locale === DEFAULT_LOCALE || acceptedTags.has(locale)) {
    return locale;
  }
  if (refusedTags.has(locale)) {
    return DEFAULT_LOCALE;
  }
  try {
    Intl.getCanonicalLocales(locale);
    acceptedTags.add(locale);
    return locale;
  } catch (error) {
    refusedTags.add(locale);
    console.warn(`[FormatUtil] Writing numbers in English: the language tag "${locale}" is not one Intl accepts.`, error);
    return DEFAULT_LOCALE;
  }
}

/**
 * The language numbers and dates are written in: the one MAIDR speaks, or
 * English where `Intl` does not accept its tag.
 *
 * @returns The locale to write in
 */
function writingLocale(): string {
  return acceptedLocale(speakingLocale());
}

/**
 * How one language writes a number: whole, and grouped into thousands.
 */
interface NumberWriters {
  readonly plain: Intl.NumberFormat;
  readonly grouped: Intl.NumberFormat;
  /** The decimal separator, for a number JavaScript writes with an exponent. */
  readonly decimal: string;
}

/**
 * Options every number writer shares: the digits a double carries, and the
 * digits 0 to 9 whatever the language. Some languages write their own digits
 * by default (Persian `۱۲٬۳۴۵`, Bengali `১২,৩৪৫`); braille and the rest of a
 * reading use 0 to 9, so a pack for such a language does not change them.
 */
const LATIN_DIGITS = { maximumFractionDigits: 20, numberingSystem: 'latn' } as const;

/** One {@link NumberWriters} per language, built the first time it is used. */
const numberWriters = new Map<string, NumberWriters>();

/**
 * How a language writes a number, built once per language.
 *
 * Twenty fraction digits is the most every engine takes, and more than a
 * double carries: the writers print a number with the digits it has, as
 * JavaScript's own `String(number)` does, so the rounding stays the caller's.
 * See {@link LATIN_DIGITS}.
 *
 * @param locale - The language
 * @returns Its writers
 */
function writersFor(locale: string): NumberWriters {
  let writers = numberWriters.get(locale);
  if (writers === undefined) {
    const plain = new Intl.NumberFormat(locale, { ...LATIN_DIGITS, useGrouping: false });
    writers = {
      plain,
      grouped: new Intl.NumberFormat(locale, { ...LATIN_DIGITS, useGrouping: true }),
      decimal: plain.formatToParts(1.5).find(part => part.type === 'decimal')?.value ?? '.',
    };
    numberWriters.set(locale, writers);
  }
  return writers;
}

/**
 * A number written out in full, in the language MAIDR speaks: `0.5` in
 * English, `0,5` in German. A number of {@link DEFAULT_GROUPING_THRESHOLD} or
 * more is grouped into thousands where `group` is set, the way that language
 * groups them: `12,345.68`, `12.345,68`, `12 345,68`.
 *
 * English reads as it always has, through `String(number)`. A number
 * JavaScript writes with an exponent (`1.5e+21`, `1e-7`) keeps it in every
 * language, with that language's decimal separator.
 *
 * @param value - A finite number, already rounded as it is to be read
 * @param group - Whether to group a large number into thousands
 * @returns The number as it is read
 */
function writeNumber(value: number, group: boolean): string {
  // `0` for a negative zero, as `String(-0)` writes it; Intl writes `-0`.
  const number = value === 0 ? 0 : value;
  const text = `${number}`;
  const locale = writingLocale();
  if (locale === DEFAULT_LOCALE) {
    return group ? groupThousands(number, text) : text;
  }
  const writers = writersFor(locale);
  if (/e/i.test(text)) {
    return text.replace('.', writers.decimal);
  }
  const grouping = group && Math.abs(number) >= DEFAULT_GROUPING_THRESHOLD;
  return (grouping ? writers.grouped : writers.plain).format(number);
}

/**
 * A number written out in full, without rounding or grouping, in the
 * language MAIDR speaks: `0.995` in English, `0,995` in German.
 *
 * For a number whose caller has chosen its precision, such as a correlation
 * coefficient kept short of one.
 *
 * @param value - A finite number
 * @returns The number as it is read
 */
export function numberText(value: number): string {
  return writeNumber(value, false);
}

/**
 * The decimal separator of the language MAIDR speaks: `.` in English, `,` in
 * German.
 *
 * @returns The separator
 */
function decimalSeparator(): string {
  return decimalSeparatorIn(writingLocale());
}

/**
 * The decimal separator of a language.
 *
 * @param locale - A tag {@link acceptedLocale} returned
 * @returns The separator
 */
function decimalSeparatorIn(locale: string): string {
  return locale === DEFAULT_LOCALE ? '.' : writersFor(locale).decimal;
}

/**
 * A number as `toFixed` or `toExponential` wrote it, with a language's
 * decimal separator in place of the point.
 *
 * @param text - The number, written with `.` for decimals
 * @param locale - A tag {@link acceptedLocale} returned
 * @returns The number as it is read
 */
function withDecimalSeparator(text: string, locale: string): string {
  const decimal = decimalSeparatorIn(locale);
  return decimal === '.' ? text : text.replace('.', decimal);
}

/**
 * A number with a fixed count of decimals, rounded as `toFixed` rounds it,
 * in the language MAIDR speaks: `12.5` in English, `12,5` in German.
 *
 * For a share or a score that always reads with the same decimals, such as
 * a slice's `12.5%` of a pie.
 *
 * @param value - A finite number
 * @param decimals - The decimals to keep
 * @returns The number as it is read
 */
export function fixedText(value: number, decimals: number): string {
  return withDecimalSeparator(value.toFixed(decimals), writingLocale());
}

/** What a language writes before and after the number of a percentage. */
const percentAffixes = new Map<string, readonly [string, string]>();

/**
 * What a language writes before and after the number of a percentage, as
 * `Intl` writes it: `%` after in English, ` %` with a no-break space in
 * German, `%` before in Turkish.
 *
 * @param locale - The language
 * @returns The text before the number and the text after it
 */
function percentAffixesFor(locale: string): readonly [string, string] {
  let affixes = percentAffixes.get(locale);
  if (affixes === undefined) {
    const parts = new Intl.NumberFormat(locale, { style: 'percent', numberingSystem: 'latn' }).formatToParts(0.5);
    const number = new Set(['integer', 'group', 'decimal', 'fraction']);
    const first = parts.findIndex(part => number.has(part.type));
    const last = parts.length - 1 - [...parts].reverse().findIndex(part => number.has(part.type));
    affixes = [
      parts.slice(0, first).map(part => part.value).join(''),
      parts.slice(last + 1).map(part => part.value).join(''),
    ];
    percentAffixes.set(locale, affixes);
  }
  return affixes;
}

/**
 * A percentage with a fixed count of decimals, written as the language MAIDR
 * speaks writes one: `12.5%` in English, `12,5 %` in German. The number is
 * rounded as {@link fixedText} rounds it.
 *
 * @param percent - The percentage, where 100 is everything
 * @param decimals - The decimals to keep
 * @returns The percentage as it is read
 */
export function percentText(percent: number, decimals: number): string {
  return withPercentSign(fixedText(percent, decimals));
}

/**
 * A number already written out, made a percentage as the language MAIDR
 * speaks writes one: `12.5%` in English, `12,5 %` in German.
 *
 * @param number - The number of the percentage, as it is read
 * @returns The percentage as it is read
 */
export function withPercentSign(number: string): string {
  return withPercentSignIn(number, writingLocale());
}

/**
 * A number already written out, made a percentage as a language writes one.
 *
 * @param number - The number of the percentage, as it is read
 * @param locale - A tag {@link acceptedLocale} returned
 * @returns The percentage as it is read
 */
function withPercentSignIn(number: string, locale: string): string {
  if (locale === DEFAULT_LOCALE) {
    return `${number}%`;
  }
  const [before, after] = percentAffixesFor(locale);
  return `${before}${number}${after}`;
}

/**
 * The language a `percent`, `fixed` or `scientific` format writes in: the
 * `locale` it names, or else the language MAIDR speaks when the value is
 * read. A tag `Intl` refuses writes English.
 *
 * @param locale - The locale the format names, if any
 * @returns The locale to write in
 */
function declaredLocale(locale: string | undefined): string {
  return locale === undefined ? writingLocale() : acceptedLocale(locale);
}

/**
 * What separates the items of a list whose items can end in a number:
 * `, ` in English, `; ` in a language whose decimal separator is a comma,
 * where `0,5, 1,5` cannot be told from `0, 5, 1, 5`.
 *
 * @returns The separator
 */
export function listSeparator(): string {
  return decimalSeparator() === ',' ? '; ' : ', ';
}

/**
 * A fractional number rounded as the default format reads it: to
 * {@link DEFAULT_MAX_DECIMALS} places, or below
 * {@link SIGNIFICANT_DIGITS_BELOW} to {@link DEFAULT_SIGNIFICANT_DIGITS}
 * significant digits.
 *
 * Significant digits for a small value, and not only for one two decimals
 * would erase: rounding 0.0052 to "0.01" doubles it as surely as rounding
 * 0.0004 to "0" removes it. A small negative never reaches `toFixed`, which
 * would have rounded it to a signed zero.
 *
 * @param value - A finite number
 * @returns The rounded number
 */
function roundForReading(value: number): number {
  if (Number.isInteger(value)) {
    return value;
  }
  if (Math.abs(value) < SIGNIFICANT_DIGITS_BELOW) {
    return Number(value.toPrecision(DEFAULT_SIGNIFICANT_DIGITS));
  }
  return Number(value.toFixed(DEFAULT_MAX_DECIMALS));
}

/**
 * {@link defaultFormat} without the thousands grouping, for a number that
 * names something rather than measures it: a series called `12345`, or a
 * category drawn on an axis that mixes names and numbers. An id reads as
 * itself, digit for digit, where a quantity reads as a quantity.
 *
 * Strings pass through unchanged, integers are stringified as-is.
 *
 * A fractional number is rounded to {@link DEFAULT_MAX_DECIMALS} places, because
 * this is what a screen reader speaks aloud. A value MAIDR computes rather than
 * reads verbatim — a `barnorm` share, a percentage of a stack — carries the full
 * float, and `57.14285714285714` is sixteen digits to listen through for two
 * digits of meaning. One smaller than {@link SIGNIFICANT_DIGITS_BELOW} is
 * rounded to {@link DEFAULT_SIGNIFICANT_DIGITS} significant digits instead
 * (`0.0366`, `0.00522`), so a small value never rounds to `0` and neighbouring
 * small values read at the same precision.
 *
 * The decimal separator is the one of the language MAIDR speaks: `0.5` in
 * English, `0,5` in German.
 *
 * Rounding stops at the announcement. Sonification, braille, and extrema all
 * read the underlying numbers, so the pitch of a bar and the position of a
 * braille cell are unchanged; only the spoken text is shortened. An author who
 * needs different precision sets an explicit `AxisFormat` on the axis, which
 * takes priority over this.
 *
 * @param value - The value to format
 * @returns String representation of the value
 */
export const defaultLabelFormat: FormatFunction = (value: number | string): string => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return `${value}`;
  }
  return writeNumber(roundForReading(value), false);
};

/**
 * Default format function - converts value to string.
 * Strings pass through unchanged. A number of {@link DEFAULT_GROUPING_THRESHOLD}
 * or more has its digits grouped in threes (`12,345`), the default for every
 * axis that declares no `format`; a declared format replaces it.
 *
 * A fractional number is rounded as {@link defaultLabelFormat} describes.
 * The separators are those of the language MAIDR speaks: `12,345.68` in
 * English, `12.345,68` in German, `12 345,68` in French. A declared format
 * reads in that language too unless it names a `locale`.
 *
 * @param value - The value to format
 * @returns String representation of the value
 */
export const defaultFormat: FormatFunction = (value: number | string): string => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return `${value}`;
  }
  return writeNumber(roundForReading(value), true);
};

/** A whole string that is one decimal number, with an optional exponent. */
const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * A value as a finite number, or `null` when it is not one.
 *
 * Every numeric formatter below used `Number.parseFloat(String(value))` and
 * formatted the result unconditionally, which meant a *category name* came
 * back formatted as a number that does not exist:
 *
 *     formatters.currency('USD', 2)('Cherries')  ->  "$NaN"
 *     formatters.percent(1)('Cherries')          ->  "NaN%"
 *     formatters.number(2)('Cherries')           ->  "NaN"
 *
 * A named axis with a numeric `AxisFormat` is a legal combination —
 * {@link BarPoint.x} is `string | number`, and {@link ScatterPoint.xLabel}
 * now reaches the same place — so this is not a malformed payload being
 * punished. It is a formatter meeting a value it cannot express, and
 * announcing "g is $NaN" is a confident statement of something false, which
 * is the failure this library exists to prevent (#930).
 *
 * The rule matches one the text service already applies a layer up: a
 * non-finite *number* is announced as missing rather than as a value. Here
 * the value is real and only the formatting does not apply, so it is
 * announced as itself.
 *
 * A string counts as a number only when the whole of it is one.
 * `Number.parseFloat` reads a number off the front of a string and ignores
 * the rest, so a date met by a numeric format was announced as its year:
 *
 *     formatters.percent(1)('2023-01-15')        ->  "202300.0%"
 *     formatters.number(0)('12 Angry Men')       ->  "12"
 *     formatters.currency('USD', 2)('1,234')     ->  "$1.00"
 *
 * py-maidr wrote exactly that for a Plotly date axis whose `tickformat` it
 * took for a percentage.
 *
 * @param value - A value arriving at a formatter
 * @returns The number, or `null` when the value is not a finite number
 */
function asFiniteNumber(value: number | string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  // Decimal notation only: `Number()` would also read '' as 0 and '0x10' as 16.
  const text = String(value).trim();
  const num = DECIMAL_NUMBER.test(text) ? Number(text) : Number.NaN;
  return Number.isFinite(num) ? num : null;
}

/**
 * The locale a `currency`, `number` or `date` format without one reads in:
 * the language MAIDR speaks, and `en-US` for English, the locale such a
 * format has always read in.
 *
 * @returns A BCP 47 locale
 */
function readingLocale(): string {
  const locale = writingLocale();
  return locale === DEFAULT_LOCALE ? 'en-US' : locale;
}

/**
 * Pre-built formatter factories for common formatting patterns.
 *
 * Each returns the value unchanged when it is not the kind of thing the
 * formatter can express — see {@link asFiniteNumber}. Used internally by type
 * specifiers.
 */
export const formatters = {
  /**
   * Creates a currency formatter.
   *
   * @param currency - ISO 4217 currency code (default: 'USD')
   * @param decimals - Number of decimal places (default: 2)
   * @param locale - BCP 47 locale string (default: the language MAIDR speaks
   *   when the value is read, `en-US` for English)
   * @returns Format function that formats numbers as currency
   *
   * @example
   * formatters.currency('USD', 2)(1234.5) // "$1,234.50"
   * formatters.currency('EUR', 0, 'de-DE')(1234) // "1.234 EUR"
   */
  currency: (currency = 'USD', decimals = 2, locale?: string): FormatFunction => {
    // One Intl object per axis, not per announced value. The factory runs once
    // per layer and axis, so the options are already fixed; constructing an
    // Intl formatter costs orders of magnitude more than formatting with one,
    // and this sits on the keypress path — several values per move, whole
    // arrays of them for a scatter row or a box's outliers.
    //
    // Built on first use rather than here so a currency code or locale the
    // chart got wrong still fails where it always did — at format time, where
    // `wrapFormat` turns it into a fallback — instead of taking the layer's
    // initialisation down with it.
    //
    // Without a `locale` the language can change while the chart is open,
    // so there is one per language the reader has used.
    const built = new Map<string, Intl.NumberFormat>();
    return (value: number | string): string => {
      const num = asFiniteNumber(value);
      if (num === null) {
        return String(value);
      }
      const language = locale ?? readingLocale();
      let formatter = built.get(language);
      if (formatter === undefined) {
        formatter = new Intl.NumberFormat(language, {
          style: 'currency',
          currency,
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
        built.set(language, formatter);
      }
      return formatter.format(num);
    };
  },

  /**
   * Creates a percentage formatter.
   *
   * The number is rounded with `toFixed`, and written with the decimal
   * separator and percent sign of the `locale`, or of the language MAIDR
   * speaks when the value is read: `15.6%` in English, `15,6 %` in German.
   *
   * @param decimals - Number of decimal places (default: 1)
   * @param locale - BCP 47 locale string (default: the language MAIDR speaks)
   * @returns Format function that formats numbers as percentages
   *
   * @example
   * formatters.percent(1)(0.156) // "15.6%"
   * formatters.percent(0)(0.75) // "75%"
   */
  percent: (decimals = 1, locale?: string): FormatFunction =>
    (value: number | string): string => {
      const num = asFiniteNumber(value);
      if (num === null) {
        return String(value);
      }
      const language = declaredLocale(locale);
      return withPercentSignIn(withDecimalSeparator((num * 100).toFixed(decimals), language), language);
    },

  /**
   * Creates a date formatter using Intl.DateTimeFormat.
   *
   * An instant, such as epoch milliseconds, is read in the reader's own time
   * zone, or in the `timeZone` the options name. A date written without a time
   * of day, such as `'2023-01-15'`, is read as that day in every zone.
   *
   * Without a `locale`, a date reads in the language MAIDR speaks at the time
   * it is read: `Jan 15` in English (`en-US`), `15. Jan.` in German.
   *
   * @param options - Intl.DateTimeFormat options
   * @param locale - BCP 47 locale string (default: the language MAIDR speaks)
   * @returns Format function that formats values as dates
   *
   * @example
   * formatters.date({ month: 'short', day: 'numeric' })('2023-01-15') // "Jan 15"
   * formatters.date({ year: 'numeric', month: 'long', timeZone: 'UTC' })(1704067200000) // "January 2024"
   */
  date: (options?: Intl.DateTimeFormatOptions, locale?: string): FormatFunction => {
    // See `currency`: one Intl object per axis and language, built on first
    // use. Without a `locale` the language can change while the chart is
    // open, so there may be one per language the reader has used.
    const built = new Map<string, Intl.DateTimeFormat>();
    // JavaScript parses a date without a time of day as that day's midnight
    // in UTC. In the reader's own zone, that midnight falls on the day before
    // anywhere west of Greenwich, so "2023-01-15" was read "Jan 14" in
    // Chicago. Read in UTC, it is the day it names, whatever the zone.
    const formatterFor = (language: string, calendarDay: boolean): Intl.DateTimeFormat => {
      const key = `${calendarDay ? 'day' : 'instant'} ${language}`;
      let formatter = built.get(key);
      if (formatter === undefined) {
        formatter = new Intl.DateTimeFormat(language, calendarDay ? { ...options, timeZone: 'UTC' } : options);
        built.set(key, formatter);
      }
      return formatter;
    };
    return (value: number | string): string => {
      // `Intl.DateTimeFormat.format` *throws* a RangeError on an invalid
      // date rather than returning a NaN-ish string, and nothing between
      // here and the announcement catches it -- so a date format on a named
      // axis took the whole reading out, not just this value.
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        return String(value);
      }
      const calendarDay = typeof value === 'string' && DATE_ONLY.test(value);
      return formatterFor(locale ?? readingLocale(), calendarDay).format(date);
    };
  },

  /**
   * Creates a number formatter with optional decimal places and grouping.
   *
   * @param decimals - Number of decimal places (default: 0)
   * @param locale - BCP 47 locale string (default: the language MAIDR speaks
   *   when the value is read, `en-US` for English)
   * @returns Format function that formats numbers with grouping
   *
   * @example
   * formatters.number(2)(1234567.89) // "1,234,567.89"
   * formatters.number(0, 'de-DE')(1234567) // "1.234.567"
   */
  number: (decimals = 0, locale?: string): FormatFunction => {
    // See `currency`: one Intl object per axis and language, built on first use.
    const built = new Map<string, Intl.NumberFormat>();
    return (value: number | string): string => {
      const num = asFiniteNumber(value);
      if (num === null) {
        return String(value);
      }
      const language = locale ?? readingLocale();
      let formatter = built.get(language);
      if (formatter === undefined) {
        formatter = new Intl.NumberFormat(language, {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
        built.set(language, formatter);
      }
      return formatter.format(num);
    };
  },

  /**
   * Creates a scientific notation formatter.
   *
   * The mantissa is written with the decimal separator of the `locale`, or of
   * the language MAIDR speaks when the value is read: `1.23e+6` in English,
   * `1,23e+6` in German.
   *
   * @param decimals - Number of decimal places in mantissa (default: 2)
   * @param locale - BCP 47 locale string (default: the language MAIDR speaks)
   * @returns Format function that formats numbers in scientific notation
   *
   * @example
   * formatters.scientific(2)(1234567) // "1.23e+6"
   * formatters.scientific(3)(0.000123) // "1.230e-4"
   */
  scientific: (decimals = 2, locale?: string): FormatFunction =>
    (value: number | string): string => {
      const num = asFiniteNumber(value);
      if (num === null) {
        return String(value);
      }
      return withDecimalSeparator(num.toExponential(decimals), declaredLocale(locale));
    },

  /**
   * Creates a fixed decimal places formatter.
   *
   * Written with the decimal separator of the `locale`, or of the language
   * MAIDR speaks when the value is read: `3.14` in English, `3,14` in German.
   * Not grouped into thousands.
   *
   * @param decimals - Number of decimal places (default: 2)
   * @param locale - BCP 47 locale string (default: the language MAIDR speaks)
   * @returns Format function that formats numbers with fixed decimals
   *
   * @example
   * formatters.fixed(2)(3.14159) // "3.14"
   * formatters.fixed(0)(3.7) // "4"
   */
  fixed: (decimals = 2, locale?: string): FormatFunction =>
    (value: number | string): string => {
      const num = asFiniteNumber(value);
      if (num === null) {
        return String(value);
      }
      return withDecimalSeparator(num.toFixed(decimals), declaredLocale(locale));
    },
};

/**
 * Formatting utility functions for MAIDR value display.
 * Provides format resolution, application, and pre-built formatter factories.
 */
export abstract class FormatUtil {
  private constructor() { /* Prevent instantiation */ }

  /**
   * Resolves a format function from an AxisFormat configuration.
   *
   * Priority order:
   * 1. `function` - Function body string (custom logic)
   * 2. `type` - Format type specifier (common patterns)
   * 3. Default (toString)
   *
   * @param axisFormat - Optional axis format configuration
   * @returns Resolved format function
   */
  static resolveFormat(axisFormat?: AxisFormat): FormatFunction {
    if (!axisFormat) {
      return defaultFormat;
    }

    // Priority 1: Function body string
    if (axisFormat.function) {
      try {
        // eslint-disable-next-line no-new-func
        return new Function('value', axisFormat.function) as FormatFunction;
      } catch {
        console.warn('Invalid format function string:', axisFormat.function);
        return defaultFormat;
      }
    }

    // Priority 2: Type specifier
    if (axisFormat.type) {
      return this.resolveTypeSpecifier(axisFormat);
    }

    // Fallback: default format
    return defaultFormat;
  }

  /**
   * Resolves a format type specifier to a format function.
   *
   * @param axisFormat - Axis format configuration with type specifier
   * @returns Format function for the specified type
   */
  private static resolveTypeSpecifier(axisFormat: AxisFormat): FormatFunction {
    const { type, decimals, currency, locale, dateOptions } = axisFormat;

    switch (type as FormatType) {
      case 'currency':
        return formatters.currency(currency ?? 'USD', decimals ?? TYPE_DECIMALS.currency, locale);
      case 'percent':
        return formatters.percent(decimals ?? TYPE_DECIMALS.percent, locale);
      case 'fixed':
        return formatters.fixed(decimals ?? TYPE_DECIMALS.fixed, locale);
      case 'number':
        return formatters.number(decimals ?? TYPE_DECIMALS.number, locale);
      case 'date':
        return formatters.date(dateOptions, locale);
      case 'scientific':
        return formatters.scientific(decimals ?? TYPE_DECIMALS.scientific, locale);
      default:
        return defaultFormat;
    }
  }

  /**
   * The format a layer reads its values on one axis in: the one it declares
   * for that axis, or `undefined` where it declares none.
   *
   * An axis a layer bins -- a histogram's, a stacked or dodged histogram's,
   * a binned heatmap's -- may read with more decimals than it declares; see
   * {@link FormatUtil.separating}. The formatter service, which every
   * announcement and the description's table read through, and a trace's
   * own summary both take an axis's format from here, so the three read a
   * bin edge alike.
   *
   * @param layer - The layer
   * @param axis - The axis
   * @returns The format to read the axis's values in
   */
  static axisFormat(layer: MaidrLayer, axis: AxisType): AxisFormat | undefined {
    const format = layer.axes?.[axis]?.format;
    if (format === undefined) {
      return format;
    }
    const intervals = FormatUtil.binIntervals(layer, axis);
    return intervals.length === 0 ? format : FormatUtil.separating(format, intervals);
  }

  /**
   * The bins a layer reads on one axis, each as its two edges: a histogram's
   * on its binned axis, a stacked, dodged or normalized bar's where its
   * points carry edges, and a heatmap's where it gives `xEdges` or `yEdges`.
   *
   * @param layer - The layer
   * @param axis - The axis
   * @returns The bins' edges, empty for a layer with no bins on that axis
   */
  private static binIntervals(layer: MaidrLayer, axis: AxisType): [number, number][] {
    const sideways = resolveOrientation(layer.type, layer.orientation) === Orientation.HORIZONTAL;
    const binned = sideways ? 'y' : 'x';
    switch (layer.type) {
      case TraceType.HISTOGRAM: {
        if (axis !== binned || !Array.isArray(layer.data)) {
          return [];
        }
        // A bin missing an edge gives NaN here, which `separating` leaves out.
        const bins = layer.data as HistogramPoint[];
        return bins.map(bin => (sideways
          ? [Number(bin.yMin), Number(bin.yMax)]
          : [Number(bin.xMin), Number(bin.xMax)]));
      }
      case TraceType.DODGED:
      case TraceType.NORMALIZED:
      case TraceType.STACKED: {
        if (axis !== binned || !Array.isArray(layer.data)) {
          return [];
        }
        return (layer.data as SegmentedPoint[][])
          .flat()
          .map(point => segmentedBin(point, sideways))
          .filter(bin => bin !== undefined)
          .map(bin => [bin.min, bin.max]);
      }
      case TraceType.HEATMAP: {
        const data = layer.data as HeatmapData;
        const bins = axis === 'x'
          ? heatmapBins(data?.xEdges, data?.x?.length ?? 0)
          : axis === 'y' ? heatmapBins(data?.yEdges, data?.y?.length ?? 0) : undefined;
        return (bins ?? []).map(bin => [bin.min, bin.max]);
      }
      default:
        return [];
    }
  }

  /**
   * The format with as many more decimals as it takes for the two ends of
   * every interval read through it to read apart.
   *
   * A declared format can be coarser than the bins of a histogram: read with
   * one decimal, bins a twentieth of a unit wide were announced "1.1 through
   * 1.1", "1.1 through 1.1" and "1.1 through 1.2", two of them a point and
   * the third wider than it is. Every interval reads with the decimals the
   * one hardest to part needs, rather than each with its own, so that the
   * bins read at one precision, as they are drawn at one scale: "1.05
   * through 1.10", "1.10 through 1.15".
   *
   * Only a format that has decimals is given more: a currency, percent,
   * fixed, number or scientific one. A date or a `function` reads as
   * declared. Two ends closer together than a billionth of their size differ
   * by float noise alone, so they are not parted.
   *
   * @param format - The format an axis declares
   * @param intervals - The two ends of each interval read on that axis
   * @returns The format with the decimals it takes, or the format itself when
   *   every interval reads apart already, when none can be parted within
   *   {@link MAX_SEPARATING_DECIMALS}, or when the format cannot be read at all
   */
  static separating(
    format: AxisFormat,
    intervals: readonly (readonly [number, number])[],
  ): AxisFormat {
    if (format.function || !hasDecimals(format.type)) {
      return format;
    }
    const declared = format.decimals ?? TYPE_DECIMALS[format.type];
    if (!Number.isInteger(declared) || declared < 0) {
      return format;
    }
    const apart = intervals.filter(([low, high]) => Number.isFinite(low)
      && Number.isFinite(high)
      && Math.abs(high - low) > Math.max(Math.abs(low), Math.abs(high)) * 1e-9);

    try {
      for (let decimals = declared; decimals <= MAX_SEPARATING_DECIMALS; decimals++) {
        const candidate = decimals === declared ? format : { ...format, decimals };
        const read = FormatUtil.resolveFormat(candidate);
        if (apart.every(([low, high]) => read(low) !== read(high))) {
          return candidate;
        }
      }
    } catch (error) {
      // A currency code or locale the chart got wrong. Read as declared, and
      // `wrapFormat` falls back to the default format where each value is
      // read, as it would have without this.
      console.warn('[FormatUtil] Could not widen a format to part interval ends:', error);
    }
    return format;
  }

  /**
   * Wraps a format function with edge case handling.
   * Handles null, undefined, and NaN values gracefully.
   *
   * @param format - The format function to wrap
   * @param options - Options for handling edge cases
   * @param options.missingText - Text to display for missing/invalid values
   *   (default: the localized `common.missing` word, resolved per call)
   * @returns Wrapped format function with edge case handling
   */
  static wrapFormat(
    format: FormatFunction,
    options?: {
      missingText?: string;
    },
  ): FormatFunction {
    return (value: number | string): string => {
      // Resolved here rather than as a default parameter: the wrapper is built
      // once per axis and used for the life of the layer, so a word captured
      // at construction would keep the language the chart was created in.
      const missingText = options?.missingText ?? t('common.missing');

      // Handle null/undefined (shouldn't happen with TypeScript, but defensive)
      if (value === null || value === undefined) {
        return missingText;
      }

      // Handle NaN for numbers
      if (typeof value === 'number' && Number.isNaN(value)) {
        return missingText;
      }

      // Normal case: apply the format function.
      //
      // A chart's own `format.function` body is compiled here with `new
      // Function` and can throw on a value the axis carries but its author did
      // not have in mind — `value.toFixed(2)` meeting a category label, say.
      // Nothing above catches it: the throw leaves TextService.update, which
      // observes the trace before the review, highlight and tactile services,
      // so a single bad value costs the reader all three for that keypress,
      // and from the braille textarea's selectionchange handler it escapes
      // uncaught entirely. This is the one choke point every axis formatter
      // passes through, so the fallback belongs here.
      try {
        return format(value);
      } catch (error) {
        console.warn('[FormatUtil] Format function threw; using the default format:', error);
        return defaultFormat(value);
      }
    };
  }

  /**
   * Applies a format function to a single value or array of values.
   * When given an array, formats each element individually.
   *
   * @param value - Single value or array of values to format
   * @param formatter - Format function to apply
   * @returns Formatted string or array of formatted strings
   */
  static applyFormat(
    value: FormattableValue,
    formatter: FormatFunction,
  ): string | string[] {
    if (Array.isArray(value)) {
      return value.map(v => formatter(v));
    }
    return formatter(value);
  }
}
