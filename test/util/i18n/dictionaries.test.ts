import { dictionary, SUPPORTED_LOCALES } from '@util/i18n';
import { en } from '@util/i18n/en';
// Every dictionary is a locale pack, not part of the core, so load them all.
import '../../../src/locale/all';

type Dictionary = Record<string, string>;

/**
 * Loads every dictionary through the same registry `t()` reads from, so a
 * locale that is declared but wired to the wrong module fails here.
 * @returns Each supported locale with its dictionary
 */
function dictionaries(): Array<[string, Dictionary]> {
  return SUPPORTED_LOCALES.map(locale => [locale, (dictionary(locale) ?? {}) as Dictionary]);
}

/**
 * The placeholder names a template fills, ignoring any `|modifier`.
 * @param template - A dictionary value
 * @returns The sorted placeholder names
 */
function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)(?:\|[^}]+)?\}/g)].map(match => match[1]).sort();
}

describe('dictionaries', () => {
  const english = en as Dictionary;

  it('should have every known locale loaded', () => {
    expect(SUPPORTED_LOCALES.filter(locale => dictionary(locale) === undefined)).toEqual([]);
  });

  describe.each(dictionaries())('%s', (locale, dictionary) => {
    // A placeholder the English fills may be dropped where the language says
    // it another way -- Korean has no plural noun to fill `{noun}` with -- but
    // one the English does not fill would render as nothing.
    it('should fill only placeholders the English message fills', () => {
      const unknown = Object.keys(english).filter((key) => {
        const allowed = new Set(placeholders(english[key]));
        return placeholders(dictionary[key]).some(name => !allowed.has(name));
      });

      expect(unknown).toEqual([]);
    });

    it('should leave no message blank', () => {
      const blank = Object.keys(english).filter(
        key => english[key].trim() !== '' && dictionary[key].trim() === '',
      );

      expect(blank).toEqual([]);
    });

    // Plain HTTP removes the device APIs, so a page refused one is on HTTPS,
    // localhost or a local file already, and is not told to move to HTTPS.
    it('should not ask for HTTPS when the browser refuses a tactile display', () => {
      for (const key of ['tactile.deviceNotPermitted', 'tactile.monarchNotPermitted']) {
        expect(dictionary[key]).not.toContain('HTTPS');
        expect(dictionary[key]).toContain('allow');
      }
    });

    if (locale !== 'ko') {
      it('should not use Korean particle modifiers', () => {
        const withJosa = Object.keys(english).filter(key => /\{\w+\|[^}]+\}/.test(dictionary[key]));

        expect(withJosa).toEqual([]);
      });
    }

    if (locale !== 'en') {
      it('should translate most messages rather than copy English', () => {
        const keys = Object.keys(english).filter(key => /[A-Z]{4,}/i.test(english[key]));
        const copied = keys.filter(key => dictionary[key] === english[key]);

        // Proper nouns and key names stay as they are, but the bulk must move.
        expect(copied.length / keys.length).toBeLessThan(0.15);
      });
    }
  });

  // A reader hears one word for one thing. Each entry is a rendering that
  // another message of the same language already says differently: the key
  // names as the language's keyboards print them, the layer as the rest of
  // the dictionary calls it, the formal address the dictionary uses
  // everywhere else. The Spanish pack serves Spain and Latin America
  // alike, so it calls the key Enter, the name both recognise; Italian heads a filtered list with
  // a noun, since a participle cannot agree with every filter's gender.
  const STRAY_TERMS: Record<string, RegExp[]> = {
    es: [/\bENTER\b|\bIntro\b/, /Pantalla táctil/, /línea braille\.$/, /\b(Pulsa|Recórrela|Imagina)\b/, /\babre la\b/],
    fr: [/\bEnter\b/, /\bEscape\b/, /\bcalque\b/, /Affichage tactile/, /\bchandelier\b/],
    it: [/\bEnter\b/, /\bEscape\b/, /\b(Premi|Percorrilo|Immagina|Puoi|pubblichi)\b/, /\bapri le\b/, /\btraccia\b/, /\bMostrati:/],
    de: [/Kerzenchart/, /Panning/],
  };

  describe.each(Object.entries(STRAY_TERMS))('%s', (locale, patterns) => {
    it('should say each thing the way the rest of the dictionary does', () => {
      const messages = (dictionary(locale as Parameters<typeof dictionary>[0]) ?? {}) as Dictionary;
      const stray = Object.keys(messages).filter(key => patterns.some(pattern => pattern.test(messages[key])));

      expect(stray).toEqual([]);
    });
  });
});
