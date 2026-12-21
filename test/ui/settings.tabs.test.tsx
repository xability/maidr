/**
 * @jest-environment jsdom
 */

/**
 * Component test for the settings dialog's tabs.
 *
 * The dialog used to render every setting in one scroll — roughly thirty rows
 * deep — so finding one meant paging past all the others. The rows are now
 * split across seven tabs, which puts three things at risk that the flat list
 * could not get wrong:
 *
 * - **Edits have to survive a tab switch.** A panel the reader has left is
 *   hidden, and one they have never opened is not rendered at all, so an
 *   edit is no longer backed by a reachable field when Save is pressed from
 *   another tab. It has to be saved anyway.
 * - **The tablist has to be operable and named.** It is the only way to reach
 *   six of the seven panels, by keyboard as much as by pointer.
 * - **A blocked Save has to stay explainable.** Save is marked unavailable
 *   while the custom instruction is too short — `aria-disabled`, so it keeps
 *   its tab stop — and that field is on a tab the reader may not be looking
 *   at.
 */

import type { CommandExecutor } from '@service/commandExecutor';
import type { ChatViewModel } from '@state/viewModel/chatViewModel';
import type { SettingsViewModel } from '@state/viewModel/settingsViewModel';
import type { Settings as SettingsState } from '@type/settings';
import { describe, expect, it, jest } from '@jest/globals';
import { MaidrContext } from '@state/context';
import { ViewModelRegistry } from '@state/viewModel/registry';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_SETTINGS } from '@type/settings';
import Settings from '@ui/component/Settings';
// The `/jest-globals` entry point augments the imported `expect`; the bare
// one only augments the ambient global.
import '@testing-library/jest-dom/jest-globals';

/** The `SettingsViewModel` surface `Settings` actually calls. */
type SettingsStub = Pick<
  SettingsViewModel,
  | 'state'
  | 'load'
  | 'reset'
  | 'toggle'
  | 'saveAndClose'
  | 'tactileDisplayState'
  | 'onTactileDisplayStateChange'
  | 'supportsTactileTransport'
  | 'connectTactileDisplay'
  | 'disconnectTactileDisplay'
  | 'preloadTactileDisplay'
  | 'shortcuts'
>;

/** The `ChatViewModel` surface `Settings` actually calls. */
type ChatStub = Pick<ChatViewModel, 'updateWelcomeMessage'>;

const TAB_LABELS = [
  'General',
  'Audio',
  'Visual',
  'Braille & Tactile',
  'Keyboard Shortcuts',
  'AI',
  'About',
];

const SAVE_BUTTON_NAME = 'Save & Close Settings';

/**
 * Renders the settings dialog with stub view models.
 *
 * Only the leaves are stubbed: the registry is the production one, so the
 * component reaches its view models the same way it does at runtime.
 * @param state - The settings the dialog opens with.
 * @returns The `saveAndClose` stub, which carries what would be persisted.
 */
function renderSettings(
  state: SettingsState = DEFAULT_SETTINGS,
): jest.Mock<SettingsViewModel['saveAndClose']> {
  const saveAndClose = jest.fn<SettingsViewModel['saveAndClose']>();
  const settings: SettingsStub = {
    state,
    load: jest.fn(),
    reset: jest.fn(),
    toggle: jest.fn(),
    saveAndClose,
    // The tactile-display picker sits on one of the tabs. Nothing here
    // exercises it, but the component reads its state on every render and
    // subscribes on mount, so the stub has to answer both.
    tactileDisplayState: {
      status: 'disconnected',
      deviceName: null,
      transport: null,
      geometry: null,
      message: '',
    },
    onTactileDisplayStateChange: jest.fn(() => ({ dispose: jest.fn() })),
    supportsTactileTransport: jest.fn(() => false),
    connectTactileDisplay: jest.fn(async () => ({
      status: 'disconnected' as const,
      deviceName: null,
      transport: null,
      geometry: null,
      message: '',
    })),
    disconnectTactileDisplay: jest.fn(),
    preloadTactileDisplay: jest.fn(),
    shortcuts: jest.fn(() => []),
  };
  const chat: ChatStub = { updateWelcomeMessage: jest.fn() };

  const registry = new ViewModelRegistry();
  registry.register('settings', settings as SettingsViewModel);
  registry.register('chat', chat as ChatViewModel);

  render(
    <MaidrContext.Provider
      value={{
        viewModelRegistry: registry,
        commandExecutor: {} as unknown as CommandExecutor,
      }}
    >
      <Settings />
    </MaidrContext.Provider>,
  );

  return saveAndClose;
}

/**
 * Selects a tab the way a pointer user does.
 * @param name - The tab's accessible name.
 */
function openTab(name: string | RegExp): void {
  fireEvent.click(screen.getByRole('tab', { name }));
}

describe('settings tabs', () => {
  it('should offer every section as a named tab', () => {
    renderSettings();

    // Named, because the tablist is the dialog's table of contents: a reader
    // arrowing through it hears these and nothing else.
    expect(
      screen.getAllByRole('tab').map(tab => tab.textContent),
    ).toEqual(TAB_LABELS);
    expect(screen.getByRole('tablist')).toHaveAccessibleName(
      'Settings sections',
    );
  });

  it('should keep the tab bar\'s scroller out of the Tab order', () => {
    renderSettings();

    // The tabs scroll sideways inside the element wrapping the tablist when
    // they are wider than the dialog. Firefox makes a scroll container that
    // overflows a Tab stop of its own, so Tab from the dialog landed on it
    // rather than on the selected tab, as the docs tell readers it does.
    // jsdom lays nothing out and cannot overflow, so the element is checked
    // for the one thing that keeps any browser from stopping there.
    const scroller = screen.getByRole('tablist').parentElement;

    expect(scroller).toHaveAttribute('tabindex', '-1');
    expect(scroller?.contains(screen.getByRole('tab', { name: 'General' }))).toBe(true);
  });

  it('should open on General with only that panel mounted', () => {
    renderSettings();

    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // One panel, not seven hidden ones: the rows of the other six must not sit
    // in the accessibility tree waiting to be tabbed into.
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
    expect(screen.getByLabelText('Autoplay Duration')).toBeInTheDocument();
    expect(screen.queryByLabelText('Volume')).not.toBeInTheDocument();
  });

  it('should name each panel after the tab that opens it', () => {
    renderSettings();

    for (const label of TAB_LABELS) {
      openTab(label === 'AI' ? /^AI/ : label);

      const panel = screen.getByRole('tabpanel');
      const tab = screen.getByRole('tab', { selected: true });
      // Resolved through the DOM the way assistive technology resolves it, so
      // a reference that points at nothing fails here rather than passing on
      // the markup that was meant to produce it.
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
      expect(tab.getAttribute('aria-controls')).toBe(panel.id);
      expect(panel).toHaveAccessibleName(label);

      // Only the selected tab names a panel. The others either have none in
      // the document or have one that is hidden, and so out of the
      // accessibility tree — nothing worth pointing at either way.
      for (const other of screen.getAllByRole('tab')) {
        if (other !== tab) {
          expect(other).not.toHaveAttribute('aria-controls');
        }
      }
    }
  });

  it('should keep an edit made on a tab the reader has left', () => {
    const saveAndClose = renderSettings();

    openTab('Audio');
    fireEvent.change(screen.getByLabelText('Volume'), {
      target: { value: '35' },
    });

    // The field that carried the edit is hidden by this point, and out of the
    // accessibility tree, so what is saved can only come from the dialog's
    // own state rather than from anything the reader could still reach.
    openTab('Visual');
    fireEvent.change(screen.getByLabelText('High Contrast Levels'), {
      target: { value: '7' },
    });
    openTab('General');
    fireEvent.click(screen.getByRole('button', { name: SAVE_BUTTON_NAME }));

    const [saved] = saveAndClose.mock.calls[0];
    expect(saved.general.volume).toBe(35);
    expect(saved.general.highContrastLevels).toBe(7);
  });

  it('names the scatter depth choices and explains how a zero echo count affects them', () => {
    renderSettings();

    openTab('Audio');

    const depth = screen.getByRole('radiogroup', { name: 'Scatter Plot Depth' });
    const count = screen.getByRole('spinbutton', { name: '3D Echo Count' });
    expect(depth).toHaveAccessibleDescription(/0 silences both depth cues/);
    expect(count).toHaveAccessibleDescription(/0 silences both depth cues/);
    expect(screen.getByRole('radio', { name: /larger Z values sound farther away/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Counted echoes/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'No depth cue' })).not.toBeChecked();
  });

  it.each([
    { name: /Counted echoes/, mode: 'echo' },
    { name: /No depth cue/, mode: 'off' },
  ])('keeps echo preferences when saving $mode from another tab', ({ name, mode }) => {
    const echoes = { echoCount: 7, echoVolume: 30, echoDuration: 0.5 };
    const saveAndClose = renderSettings({
      ...DEFAULT_SETTINGS,
      general: { ...DEFAULT_SETTINGS.general, ...echoes },
    });

    openTab('Audio');
    fireEvent.click(screen.getByRole('radio', { name }));
    openTab('General');
    fireEvent.click(screen.getByRole('button', { name: SAVE_BUTTON_NAME }));

    const [saved] = saveAndClose.mock.calls[0];
    expect(saved.general).toMatchObject({ scatterDepthMode: mode, ...echoes });
  });

  it('should move focus along the tablist without selecting as it goes', () => {
    renderSettings();

    // `docs/BRAILLE.md` tells blind readers to Tab to the tablist, arrow to
    // "Braille & Tactile" and press Enter. This covers the arrow half of that
    // sequence: focus has to move without selecting, or a reader arrowing
    // past a tab would open every panel they cross — which for the AI panel
    // means contacting a provider they were only passing.
    //
    // The Enter half is deliberately not asserted here. `Tab` is a `<button>`,
    // so Enter reaches it as a synthesised click, and jsdom does not
    // synthesise one. `dialogAccessibility.spec.ts` walks the whole documented
    // sequence in a real browser instead.
    const tabs = screen.getAllByRole('tab');
    tabs[0].focus();
    for (let i = 0; i < 3; i++) {
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });
    }

    expect(document.activeElement).toHaveTextContent('Braille & Tactile');
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('General');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('General');
  });

  it('should keep a visited panel mounted so re-entering it costs nothing', () => {
    renderSettings();

    openTab(/^AI/);
    const field = screen.getByLabelText('OpenAI API Key');

    openTab('General');

    // Still the same element, not a replacement: `useCredentialProbe` keys
    // its result to the hook instance, so a remount would drop back to
    // "unknown" — re-sending the key and disabling the model dropdown the
    // reader had already been given.
    openTab(/^AI/);
    expect(screen.getByLabelText('OpenAI API Key')).toBe(field);
  });

  it('should keep an unvisited panel out of the document entirely', () => {
    renderSettings();

    // The other side of that bargain: nothing of the AI panel exists until
    // the reader asks for it, so no provider is contacted for a reader who
    // never opens it.
    expect(screen.queryByLabelText('OpenAI API Key')).not.toBeInTheDocument();
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);

    openTab(/^AI/);
    openTab('General');

    // Visited and now hidden, so it is out of the accessibility tree even
    // though it is still in the DOM.
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
    expect(
      screen.getByRole('tabpanel'),
    ).toHaveAccessibleName('General');
  });

  it('should keep an LLM edit made on a tab the reader has left', () => {
    const saveAndClose = renderSettings();

    openTab(/^AI/);
    // The label names the MUI wrapper, so the field itself is the input
    // inside it — the same shape `settings.probeStatus.test.tsx` reaches for.
    const field = screen
      .getByLabelText('OpenAI API Key')
      .querySelector('input') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'sk-typed-on-the-ai-tab' } });

    openTab('About');
    fireEvent.click(screen.getByRole('button', { name: SAVE_BUTTON_NAME }));

    const [saved] = saveAndClose.mock.calls[0];
    expect(saved.llm.models.OPENAI.apiKey).toBe('sk-typed-on-the-ai-tab');
  });

  it('should say where the edit blocking Save is when its tab is closed', () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: {
        ...DEFAULT_SETTINGS.llm,
        expertiseLevel: 'custom',
        customInstruction: 'too short',
      },
    });

    // Marked unavailable rather than `disabled`, so it keeps its place in the
    // tab order and the reason stays reachable from the button itself.
    const save = screen.getByRole('button', { name: SAVE_BUTTON_NAME });
    expect(save).toHaveAttribute('aria-disabled', 'true');
    expect(save).not.toBeDisabled();

    // Two nodes carry the reason, and each has a job the other cannot do.
    // The footer's is a live region: it announces the moment Save becomes
    // unavailable, to a reader who is looking elsewhere.
    const hint = document.querySelector('.settings-footer-hint');
    expect(hint).toHaveAttribute('role', 'status');
    expect(hint).toHaveTextContent(
      'Custom instructions on the AI tab must be at least 10 characters long',
    );

    // The button's is a description, read when the reader arrives at it —
    // which a live region fired minutes earlier would not be.
    const describedBy = save.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)).toHaveTextContent(
      'Custom instructions on the AI tab must be at least 10 characters long',
    );
    // The visible label stays inside the accessible name rather than being
    // replaced by it, so "AI" is still what a reader hears the tab called.
    expect(
      screen.getByRole('tab', { name: 'AI needs attention' }),
    ).toBeInTheDocument();
  });

  it('should announce the footer hint by mutating a region that was already there', async () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: {
        ...DEFAULT_SETTINGS.llm,
        expertiseLevel: 'custom',
        customInstruction: 'too short',
      },
    });

    openTab(/^AI/);

    // The region has to exist before its text does. Observed rather than
    // asserted on the text, because the text alone reads the same whether the
    // region was mutated or created holding it — and only the mutation is
    // what a screen reader announces.
    const region = document.querySelector('.settings-footer-hint');
    expect(region).not.toBeNull();

    const mutations: string[] = [];
    const observer = new MutationObserver(() => {
      mutations.push((region as HTMLElement).textContent ?? '');
    });
    observer.observe(region as HTMLElement, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    // Leaving the AI tab is the only way the hint can appear: the fields that
    // invalidate the instruction are on the tab that suppresses it.
    openTab('General');
    // `MutationObserver` delivers on a microtask, so the records are not in
    // hand until the queue drains.
    await Promise.resolve();
    observer.disconnect();

    expect(mutations).not.toHaveLength(0);
    expect(mutations[mutations.length - 1]).toBe(
      'Custom instructions on the AI tab must be at least 10 characters long',
    );
  });

  it('should save on Option+S on a Mac, where the key arrives as ß', () => {
    const saveAndClose = renderSettings();

    // macOS composes a character under Option, so the letter is only in
    // `code`. Matching `key` alone left the shortcut the Save button
    // advertises, and `docs/BRAILLE.md` tells readers to use, dead on a Mac.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ß', code: 'KeyS', altKey: true });

    expect(saveAndClose).toHaveBeenCalledTimes(1);
  });

  it('should follow the letter typed, not the key position, when the key names one', () => {
    const saveAndClose = renderSettings();

    // Dvorak puts O where QWERTY has S. Alt+O there is not a save.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'o', code: 'KeyS', altKey: true });

    expect(saveAndClose).not.toHaveBeenCalled();
  });

  it('should open the tab holding the reason when a blocked Alt+S is pressed', () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: {
        ...DEFAULT_SETTINGS.llm,
        expertiseLevel: 'custom',
        customInstruction: 'too short',
      },
    });

    // The dialog advertises Alt+S on the Save button, and `docs/BRAILLE.md`
    // tells readers to use it. Swallowing the keypress leaves someone who
    // took that advice with no response of any kind — so it takes them to
    // the field instead.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 's', altKey: true });

    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('AI');
    // The panel is named by the badged tab, so entering it repeats why the
    // reader was sent here.
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('AI needs attention');
    expect(
      document.getElementById(
        screen.getByLabelText('Custom Instructions').getAttribute('aria-describedby') as string,
      ),
    ).toHaveTextContent('Custom instructions must be at least');
  });

  it('should announce the instruction warning by mutating, not by appearing', async () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: { ...DEFAULT_SETTINGS.llm, expertiseLevel: 'custom', customInstruction: '' },
    });

    openTab(/^AI/);
    const field = screen.getByLabelText('Custom Instructions');
    const region = document.getElementById(
      field.getAttribute('aria-describedby') as string,
    );
    // Present before it has anything to say. A region created already holding
    // its text is routinely not announced, which is why the polite role only
    // works if the region outlives its content.
    expect(region).not.toBeNull();
    expect(region).toHaveAttribute('role', 'status');

    const mutations: string[] = [];
    const observer = new MutationObserver(() => {
      mutations.push((region as HTMLElement).textContent ?? '');
    });
    observer.observe(region as HTMLElement, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    // Long enough to clear the bar, so the warning goes away and comes back.
    fireEvent.change(field, { target: { value: 'a'.repeat(20) } });
    await Promise.resolve();
    fireEvent.change(field, { target: { value: 'short' } });
    await Promise.resolve();
    observer.disconnect();

    expect(mutations).not.toHaveLength(0);
    expect(mutations[mutations.length - 1]).toContain(
      'Custom instructions must be at least',
    );
  });

  it('should announce the warning when Custom is picked, not spring it into being', async () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: { ...DEFAULT_SETTINGS.llm, expertiseLevel: 'basic', customInstruction: '' },
    });

    openTab(/^AI/);

    // The region has to be there before "Custom" is picked. Choosing it is
    // the ordinary way into this state — the instruction is empty, so the
    // warning is true immediately — and if the region arrived carrying that
    // first message it would be the case the polite role cannot survive.
    const region = document.querySelector('[id$="-custom-instruction-status"]');
    expect(region).not.toBeNull();
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveTextContent('');

    const mutations: string[] = [];
    const observer = new MutationObserver(() => {
      mutations.push((region as HTMLElement).textContent ?? '');
    });
    observer.observe(region as HTMLElement, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    // A MUI `Select`, so it opens on mousedown and commits on the option
    // click rather than taking a value the way a native select would.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Expertise Level' }));
    fireEvent.click(screen.getByRole('option', { name: 'Custom' }));
    // `MutationObserver` delivers on a microtask, so the records are not in
    // hand until the queue drains.
    await Promise.resolve();
    observer.disconnect();

    // The field itself arrived with the switch; only the warning had to be a
    // change to something already standing.
    expect(screen.getByLabelText('Custom Instructions')).toBeInTheDocument();
    expect(mutations).not.toHaveLength(0);
    expect(mutations[mutations.length - 1]).toContain(
      'Custom instructions must be at least',
    );
  });

  it('should keep an unavailable Save reachable and answering', () => {
    const saveAndClose = renderSettings({
      ...DEFAULT_SETTINGS,
      llm: {
        ...DEFAULT_SETTINGS.llm,
        expertiseLevel: 'custom',
        customInstruction: 'too short',
      },
    });

    const save = screen.getByRole('button', { name: SAVE_BUTTON_NAME });
    // In the tab order, which `disabled` would have taken it out of — the
    // whole point, since a button a reader never reaches cannot explain
    // itself however good its description is.
    expect(save).not.toHaveAttribute('tabindex', '-1');
    save.focus();
    expect(document.activeElement).toBe(save);

    fireEvent.click(save);

    // Answers rather than doing nothing, and answers the same way the
    // shortcut does — the two go through one path.
    expect(saveAndClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole('tab', { name: 'AI needs attention' }),
    );
  });

  it('should move focus to that tab every time a save is refused', () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: {
        ...DEFAULT_SETTINGS.llm,
        expertiseLevel: 'custom',
        customInstruction: 'too short',
      },
    });

    // Open the AI tab first, which is the ordinary case: it is where the
    // instruction was typed. Its panel — and the warning inside it — is
    // mounted from then on, so selecting it again changes nothing in the DOM
    // and announces nothing on its own. Moving focus is the whole response.
    openTab(/^AI/);
    openTab('General');

    // Twice, because a second refusal must answer as loudly as the first. It
    // is the repeat that a state flag would have swallowed.
    for (let attempt = 1; attempt <= 2; attempt++) {
      (screen.getByLabelText('Autoplay Duration') as HTMLElement).focus();

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 's', altKey: true });

      expect(document.activeElement).toBe(
        screen.getByRole('tab', { name: 'AI needs attention' }),
      );
      // Selected before focus arrives, so the tab is not announced as an
      // unselected one the reader has merely landed on.
      expect(document.activeElement).toHaveAttribute('aria-selected', 'true');

      openTab('General');
    }
  });

  it('should drop the footer hint on the tab that already shows the reason', () => {
    renderSettings({
      ...DEFAULT_SETTINGS,
      llm: {
        ...DEFAULT_SETTINGS.llm,
        expertiseLevel: 'custom',
        customInstruction: 'too short',
      },
    });

    openTab(/^AI/);

    // The panel's own warning sits beside the field. Repeating it in the
    // footer would announce the same sentence twice to a reader who is
    // already looking at the field it is about.
    // Resolved the way a reader reaches it — through the field's own
    // description — rather than by role, which would not distinguish it from
    // the dialog's other status regions.
    const field = screen.getByLabelText('Custom Instructions');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    const describedBy = field.getAttribute('aria-describedby');
    expect(document.getElementById(describedBy as string)).toHaveTextContent(
      'Custom instructions must be at least',
    );

    // The footer's own region specifically: the Save button's description
    // carries similar words and is meant to be there on every tab.
    expect(document.querySelector('.settings-footer-hint')).toHaveTextContent('');
  });
});
