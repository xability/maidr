import antfu from '@antfu/eslint-config';

const config: ReturnType<typeof antfu> = antfu({
  type: 'lib',
  ignores: [
    'README.md',
    'E2E_TESTING.md',
    'E2E.md',
    '.github/',
    '.claude/',
    '.claude/**',
    // The Claude review action copies a pull request's CLAUDE.md, .claude/
    // and .husky/ here before restoring the base branch's versions, and
    // leaves the copy in the checkout. Those files are ignored where they
    // live; without this, their copies fail the markdown formatter on every
    // review.
    '.claude-pr/',
    '.claude-pr/**',
    'docs/',
    'CLAUDE.md',
    '_site/',
    '_site/**',
    'dist/',
    'coverage/',
    'node_modules/',
    'playwright-report/',
    'test-results/',
    'examples/',
    // RequireJS as Quarto loads it, kept byte for byte; see the README beside it.
    'e2e_tests/fixtures/amd/require.min.js',
    'e2e_tests/specs/debug-review.spec.ts',
    // A page as Quarto wrote it, which the fixture has to stay; the HTML
    // formatter cannot parse Quarto's markup.
    'e2e_tests/fixtures/multi-chart/py-quarto-inline.html',
    // A Quarto render cut down, and Quarto's own mermaid-init.js, kept as
    // Quarto wrote them; see the comment at the top of diagrams.html.
    'e2e_tests/fixtures/quarto/',
  ],
  rules: {
    'style/brace-style': ['error', '1tbs'],
    'unused-imports/no-unused-vars': ['error', {
      vars: 'all',
      varsIgnorePattern: '^_',
      args: 'after-used',
      argsIgnorePattern: '^_',
      // Special exception for catch parameters
      ignoreRestSiblings: true,
      caughtErrors: 'none',
      caughtErrorsIgnorePattern: '^_',
    }],
  },
  stylistic: {
    semi: true,
  },
  formatters: {
    css: true,
    html: true,
    markdown: 'prettier',
  },
}).append({
  // A key dispatched straight at the keyboard skips BasePage's
  // synchronisation, so its announcement can land during the NEXT action and
  // satisfy that action's wait early — the assertion then reads the region
  // before its own announcement arrives. Layer switches are the usual case.
  //
  // Use `pressKey` for a keypress that announces nothing, and
  // `pressKeyAwaitingAnnouncement` for one that does.
  //
  // `base-page.ts` is in scope too, with a single inline disable on the one
  // sanctioned call site inside `pressKey`. Excluding the whole file would
  // leave the invariant resting on discipline exactly where a new helper is
  // most likely to be added; an explicit exception at the one line that is
  // allowed to press a key says the same thing and stays enforceable.
  files: ['e2e_tests/page-objects/**/*.ts'],
  rules: {
    'no-restricted-syntax': ['error', {
      selector: 'CallExpression[callee.property.name=\'press\'][callee.object.property.name=\'keyboard\']',
      message: 'Do not press keys directly in a page object. Use this.pressKey() for a silent key, or this.pressKeyAwaitingAnnouncement() when MAIDR announces the result.',
    }],
  },
}, {
  // The same bypass one level up. `pressKeyCombination` routes through
  // `pressKey`, so the mark is cleared and nothing goes unwrapped — but it
  // does not *wait*, and a modified data-point move announces. `moveToTop` in
  // boxplotVertical-page.ts was the live case.
  //
  // Scoped to `plots/**` rather than all of `page-objects/**`: base-page's own
  // direct callers are the menu and dialog openers, which are asserted on
  // visibility rather than on an announcement, and `moveToDataPoint` is where
  // the wrapped combination lives.
  // Both selectors are repeated here on purpose: flat config replaces a rule's
  // options rather than merging them, so listing only the new one would switch
  // the keypress ban off for exactly the directory it was written for.
  files: ['e2e_tests/page-objects/plots/**/*.ts'],
  rules: {
    'no-restricted-syntax': ['error', {
      selector: 'CallExpression[callee.property.name=\'press\'][callee.object.property.name=\'keyboard\']',
      message: 'Do not press keys directly in a page object. Use this.pressKey() for a silent key, or this.pressKeyAwaitingAnnouncement() when MAIDR announces the result.',
    }, {
      selector: 'CallExpression[callee.property.name=\'pressKeyCombination\']',
      message: 'Do not call pressKeyCombination() from a plot page object: it presses the key but does not wait for the announcement. Use this.moveToDataPoint(key, action, true) for a modified move.',
    }],
  },
}, {
  // `sr-only` hides nothing here — MAIDR ships no stylesheet to define it, so
  // the class leaves an ordinary visible element. `src/ui/visuallyHidden.ts`
  // holds the reasoning and the replacement.
  //
  // Matched on the AST because the source-text version of this guard was wrong
  // three times over, each in a way that passed silently. Scoping to
  // `className` also leaves `TypingEffect`'s `h2` override alone, since that
  // reads the class in a `style` attribute rather than assigning one.
  files: ['src/**/*.ts', 'src/**/*.tsx'],
  rules: {
    'no-restricted-syntax': ['error', {
      selector: 'JSXAttribute[name.name=\'className\'] Literal[value=/(^|\\s)sr-only(\\s|$)/]',
      message: 'Nothing defines .sr-only in MAIDR, so this element is visible. Use the visuallyHidden style object from @ui/visuallyHidden.',
    }, {
      selector: 'JSXAttribute[name.name=\'className\'] TemplateElement[value.raw=/(^|\\s)sr-only(\\s|$)/]',
      message: 'Nothing defines .sr-only in MAIDR, so this element is visible. Use the visuallyHidden style object from @ui/visuallyHidden.',
    }, {
      // `children` is a React node, not a string. Interpolating it yields
      // "[object Object]" for anything but a bare string — an element for
      // `[**bold**](url)`, an array for mixed content — and `aria-label`
      // replaces the accessible name rather than supplementing it, so the
      // visible text is not a fallback. A chat link announced as
      // "Link: [object Object]" is where this came from.
      //
      // An element's own text is already its accessible name. Deriving one
      // from children can at best reproduce that and at worst destroy it.
      // One selector, not two. `props.children` is a MemberExpression whose
      // property is an Identifier named `children`, so matching the identifier
      // covers the member access as well — a separate MemberExpression
      // selector was redundant, and only showed up as redundant because
      // breaking it left the test still passing.
      //
      // Matches the name, not the value, so it errs in both directions: a
      // renamed binding (`const { children: kids } = props`) passes, and a
      // `children` belonging to something other than React would be reported.
      // Both are the limit of a syntactic selector rather than something to
      // widen — closing either needs scope or type information the rule does
      // not have — and the shape this exists to stop is the one that was
      // actually written. A false report is at least loud, and silenced at
      // the line with a reason.
      selector: 'JSXAttribute[name.name=\'aria-label\'] Identifier[name=\'children\']',
      message: 'Do not build aria-label from children: it stringifies to "[object Object]" unless the child is a plain string, and aria-label replaces the accessible name the element already had.',
    }],
  },
}, {
  // The model is the bottom of the MVVC stack — VIEW → VIEWMODEL → SERVICE →
  // MODEL — and `.claude/rules/model.md` says so in one line: "Never import
  // from `src/service/`, `src/state/`, or `src/ui/`. The model notifies; it
  // does not call." That was a rule nobody could break loudly. Three files had
  // drifted across it, and the only thing standing between the codebase and a
  // fourth was a reviewer remembering the sentence.
  //
  // A model file that wants something from one of those layers is telling you
  // the thing is in the wrong place: lift the pure part into `src/util/` and
  // let the service call it too, or move the behaviour onto the model object
  // it already operates on. Both were the answer here — the x-value helpers
  // went to `@util/navigation`, layer switching went onto `Subplot`.
  //
  // `regex` rather than `group`: gitignore-style patterns cannot express the
  // relative spellings, and every one of them resolves to the same forbidden
  // directory. The second alternative therefore matches the directory
  // anywhere in a relative specifier rather than at a fixed depth —
  // `../service/x`, `../../service/x` and `../../src/service/x` are one
  // violation written three ways. `@type/state` is untouched: the alias
  // branch matches `@state/`, not a path segment that happens to read `state`.
  //
  // `hotkeys-js` is here for the same reason under a different name.
  // `KeybindingService` owns the hotkeys scope and unbinds its own handlers
  // on teardown; a model that calls `hotkeys.setScope` becomes a second
  // writer to that global, invisible to the service meant to manage it — and
  // it forced five model tests to `jest.mock('hotkeys-js')` just to construct
  // a `Context`.
  //
  // `test/model/layerBoundary.test.ts` lints a fixture through this config and
  // fails if any of it stops being reported.
  files: ['src/model/**/*.ts', 'src/model/**/*.tsx'],
  rules: {
    'no-restricted-imports': ['error', {
      paths: [{
        name: 'hotkeys-js',
        message: 'The keyboard library belongs to KeybindingService (src/service/keybinding.ts). Fire an event from the model and let a service apply it.',
      }],
      patterns: [{
        regex: '^(@(service|state|ui)(/|$)|\\.{1,2}/(.*/)?(service|state|ui)(/|$))',
        message: 'The model layer must not import from src/service/, src/state/ or src/ui/ (.claude/rules/model.md). The model notifies; it does not call. Put a shared helper in src/util/ instead.',
      }],
    }],
  },
}, {
  // npm's `files` is order-sensitive: a negation only excludes what an earlier
  // pattern already included. Sorted ascending, `!dist/**/*.map` lands before
  // `dist`, which then re-includes everything it just excluded, and every
  // sourcemap is published again — verified with `npm pack --dry-run`, which
  // is also the way to check this if the array is ever touched.
  // `test/scripts/publishedPackage.test.ts` pins the ordering so the fix
  // cannot be undone by an autofix.
  //
  // package.json takes no comments, so the warning has to live here. Upstream
  // scopes this rule to `pathPattern: '^files$'`, so turning it off costs
  // nothing else — `keywords` and every other array stay unaffected.
  files: ['package.json'],
  rules: {
    'jsonc/sort-array-values': 'off',
  },
}, {
  // Printing to the terminal is what a command does, as with `scripts/`.
  files: ['bin/**/*.mjs'],
  rules: {
    'no-console': 'off',
    'antfu/no-top-level-await': 'off',
  },
});

export default config;
