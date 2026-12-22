import type { UnknownAction } from '@reduxjs/toolkit';
import type { AudioService } from '@service/audio';
import type { ChatService } from '@service/chat';
import type { ChatState } from '@state/viewModel/chatViewModel';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { MODEL_VERSIONS } from '@service/modelVersions';
import { createMaidrStore } from '@state/store';
import chatReducer, { chatActions, ChatViewModel } from '@state/viewModel/chatViewModel';

/**
 * Message ids have to be unique within a conversation (#705).
 *
 * They were `Date.now()` alone, which is unique only if no two are minted in
 * the same millisecond — a bound nothing enforces. What made it matter is #704:
 * each message's DOM id scope is derived from its message id, so two messages
 * sharing one share a scope, their footnote ids collide again, and a reference
 * resolves to whichever note comes first in document order. Everything still
 * renders, which is why it would not have been noticed.
 *
 * The clock is frozen rather than left to run, because a real clock makes the
 * old behaviour pass whenever two dispatches happen to straddle a millisecond
 * boundary — the flakiness being removed, used as the test's own oracle.
 *
 * These go through the action creators rather than dispatching by action type
 * as the other view model tests do. The id is minted in `prepare`, so an action
 * built by hand carries no id at all and the test would pass on `undefined`
 * being equal to itself.
 */

/** Applies a sequence of actions to a fresh chat state. */
function dispatch(...actions: UnknownAction[]): ChatState {
  return actions.reduce<ChatState>(
    (state, action) => chatReducer(state, action),
    chatReducer(undefined, { type: '@@INIT' }),
  );
}

// Restored here rather than at the end of the one test that fakes them: an
// assertion that throws never reaches a trailing call, which would leave the
// clock frozen for the rest of the file. Harmless as the cases stand — neither
// of the others reads the clock — but the failure it would cause is the kind
// that looks like it belongs to the test it surfaces in.
afterEach(() => {
  jest.useRealTimers();
});

describe('chat message ids', () => {
  test('are distinct for messages added in the same millisecond', () => {
    // Frozen, so every id below is minted from one `Date.now()`. Without the
    // sequence they are all the same string.
    jest.useFakeTimers().setSystemTime(new Date('2026-08-02T00:00:00.000Z'));

    const state = dispatch(
      chatActions.addUserMessage({ text: 'first', timestamp: 'now' }),
      chatActions.addUserMessage({ text: 'second', timestamp: 'now' }),
      chatActions.addSystemMessage({ text: 'third', timestamp: 'now' }),
      chatActions.addPendingResponse({ model: 'OPENAI', timestamp: 'now' }),
      chatActions.addPendingResponse({ model: 'OPENAI', timestamp: 'now' }),
    );

    const ids = state.messages.map(message => message.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });

  test('keep the prefix MessageBubble reads them by', () => {
    // `MessageBubble` shows the disabled-state hint only for a system message
    // and tells one apart with `id.startsWith('system-')`. Nothing else about
    // the format is depended on, but that much is.
    const state = dispatch(
      chatActions.addUserMessage({ text: 'a', timestamp: 'now' }),
      chatActions.addSystemMessage({ text: 'b', timestamp: 'now' }),
      chatActions.addPendingResponse({ model: 'ANTHROPIC_CLAUDE', timestamp: 'now' }),
    );

    const [user, system, response] = state.messages.map(message => message.id);
    expect(user.startsWith('msg-')).toBe(true);
    expect(system.startsWith('system-')).toBe(true);
    expect(response.startsWith('resp-')).toBe(true);
    // The model stays in the id, where it has always been.
    expect(response.endsWith('-ANTHROPIC_CLAUDE')).toBe(true);
  });

  test('are minted in the action, leaving the reducer pure', () => {
    // Applying one action twice must give the same state — which is what
    // "reducers assign the payload and nothing more" means in
    // `rules/viewmodel.md`. Generating the id inside the reducer would produce
    // a different id each time the same action was replayed.
    const action = chatActions.addUserMessage({ text: 'a', timestamp: 'now' });
    const initial = chatReducer(undefined, { type: '@@INIT' });

    expect(chatReducer(initial, action)).toEqual(chatReducer(initial, action));
  });
});

/**
 * Suggestion ids, which the same fix reached and no test covered.
 *
 * Asserting that one batch's ids are distinct would not test this. They were
 * `suggestion-<time>-1..5`, numbered within the batch, so one batch was already
 * unique and stayed unique — such a case passes both before and after the fix.
 * What changed is across batches: the counter used to restart at 1 for every
 * call, so two batches generated in the same millisecond were the same five
 * strings. That is the assertion below.
 *
 * This goes through `ChatViewModel` rather than the reducer because
 * `generateSuggestions` is a private method on the class; `updateSuggestions`
 * is the public surface that reaches it.
 */
describe('chat suggestion ids', () => {
  /**
   * A view model whose store is real and whose services are never reached.
   *
   * The constructor calls `loadInitialMessage`, which only dispatches, and the
   * path under test only reads settings and messages — so neither service is
   * touched. Should that stop being true, the call throws on the spot rather
   * than reading a plausible stub value.
   * @returns The view model, and the store to read suggestions back from.
   */
  function chatViewModel(): { model: ChatViewModel; store: ReturnType<typeof createMaidrStore> } {
    const store = createMaidrStore();
    const model = new ChatViewModel(store, {} as ChatService, {} as AudioService);
    return { model, store };
  }

  test('are distinct across two batches generated in the same millisecond', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-02T00:00:00.000Z'));
    const { model, store } = chatViewModel();

    // The welcome message the constructor adds is a system message, so it is
    // not from the user and suggestions are generated rather than skipped.
    model.updateSuggestions();
    const first = store.getState().chat.suggestions.map(suggestion => suggestion.id);
    model.updateSuggestions();
    const second = store.getState().chat.suggestions.map(suggestion => suggestion.id);

    expect(first.length).toBeGreaterThan(0);
    expect(second).toHaveLength(first.length);
    expect(new Set([...first, ...second]).size).toBe(first.length + second.length);
  });
});

describe('chat snapshot', () => {
  /**
   * A view model over a real store with one provider enabled, whose service
   * records what it is handed.
   * @param image - What the snapshot's rasterisation resolves to.
   * @returns The view model, the store and the recorded calls.
   */
  function setup(
    image: Promise<string>,
    respond: (call: number) => { success: boolean; data?: string; error?: string } = () => ({ success: true, data: 'ok' }),
  ): {
    model: ChatViewModel;
    store: ReturnType<typeof createMaidrStore>;
    calls: string[];
    requests: { snapshot?: unknown; history?: unknown; version?: string }[];
  } {
    const store = createMaidrStore();
    const { llm } = store.getState().settings;
    store.dispatch({
      type: 'settings/update',
      payload: {
        llm: {
          ...llm,
          models: {
            ...llm.models,
            OPENAI: { ...llm.models.OPENAI, enabled: true, apiKey: 'sk-test' },
          },
        },
      },
    });

    const calls: string[] = [];
    const requests: { snapshot?: unknown; history?: unknown; version?: string }[] = [];
    const snapshot = { image, positionText: 'verbose point', json: '{}' };
    const service = {
      captureSnapshot: () => {
        calls.push('capture');
        return snapshot;
      },
      sendMessage: async (_model: string, request: { snapshot?: unknown; history?: unknown; version?: string }) => {
        calls.push('send');
        requests.push(request);
        return respond(requests.length);
      },
    } as unknown as ChatService;
    const audio = {
      playWaitingTone: () => 1,
      stop: () => {},
      playCompleteTone: () => {},
    } as unknown as AudioService;
    return { model: new ChatViewModel(store, service, audio), store, calls, requests };
  }

  test('is captured once and shared with the provider', async () => {
    const { model, calls, requests } = setup(Promise.resolve('data:image/jpeg;base64,QUJD'));

    await model.sendMessage('What is here?');

    expect(calls).toEqual(['capture', 'send']);
    expect(requests[0].snapshot).toEqual(expect.objectContaining({ positionText: 'verbose point' }));
  });

  test('asks the catalog\'s default model until the reader picks one', async () => {
    const { model, store, requests } = setup(Promise.resolve(''));
    const { default: version, labels } = MODEL_VERSIONS.OPENAI;
    expect(store.getState().settings.llm.models.OPENAI.version).toBe('');

    await model.sendMessage('What is here?');
    model.updateWelcomeMessage();

    expect(requests[0].version).toBe(version);
    const welcome = store.getState().chat.messages.find(m => m.isWelcomeMessage);
    expect(welcome?.text).toContain(labels[version]);
    expect(welcome?.modelSelections?.[0].version).toBe(version);
  });

  test('puts the image the AI is given on the user message in the transcript', async () => {
    const { model, store } = setup(Promise.resolve('data:image/jpeg;base64,QUJD'));

    await model.sendMessage('What is here?');

    expect(store.getState().chat.messages.find(m => m.isUser)?.image).toBe('data:image/jpeg;base64,QUJD');
  });

  test('leaves the message without an image when rasterising produced nothing', async () => {
    const { model, store } = setup(Promise.resolve(''));

    await model.sendMessage('What is here?');

    expect(store.getState().chat.messages.find(m => m.isUser)?.image).toBeUndefined();
  });

  test('does not capture a snapshot when no provider is enabled', async () => {
    const { model, store, calls } = setup(Promise.resolve('data:image/jpeg;base64,QUJD'));
    const { llm } = store.getState().settings;
    store.dispatch({
      type: 'settings/update',
      payload: { llm: { ...llm, models: { ...llm.models, OPENAI: { ...llm.models.OPENAI, enabled: false } } } },
    });

    await model.sendMessage('What is here?');

    expect(calls).toEqual([]);
  });

  test('ignores an image that arrives for a message that no longer exists', () => {
    const state = dispatch(
      chatActions.addUserMessage({ text: 'first', timestamp: 'now' }),
      chatActions.reset(),
      chatActions.attachMessageImage({ id: 'gone', image: 'data:image/jpeg;base64,QUJD' }),
    );

    expect(state.messages).toEqual([]);
  });

  test('sends the answered earlier exchanges along with the next question', async () => {
    const { model, requests } = setup(Promise.resolve(''));

    await model.sendMessage('first');
    await model.sendMessage('second');

    expect(requests[0].history).toEqual([]);
    expect(requests[1].history).toEqual([
      expect.objectContaining({ question: 'first', answer: 'ok', positionText: 'verbose point' }),
    ]);
  });

  test('leaves out a question the provider did not answer', async () => {
    const { model, requests } = setup(
      Promise.resolve(''),
      call => (call === 1 ? { success: false, error: 'boom' } : { success: true, data: 'ok' }),
    );

    await model.sendMessage('failed one');
    await model.sendMessage('answered one');
    await model.sendMessage('third');

    expect(requests[1].history).toEqual([]);
    expect(requests[2].history).toEqual([
      expect.objectContaining({ question: 'answered one', answer: 'ok' }),
    ]);
  });

  test('pairs each answer with its own question when the clock does not advance', async () => {
    // Frozen, so every question below is stamped with the same millisecond. A
    // pairing that goes by timestamp gives each question the other's answer.
    jest.useFakeTimers().setSystemTime(new Date('2026-08-02T00:00:00.000Z'));
    const { model, requests } = setup(
      Promise.resolve(''),
      call => (call === 1 ? { success: false, error: 'boom' } : { success: true, data: `answer ${call}` }),
    );

    await model.sendMessage('failed one');
    await model.sendMessage('answered one');
    await model.sendMessage('third');

    expect(requests[2].history).toEqual([
      expect.objectContaining({ question: 'answered one', answer: 'answer 2' }),
    ]);
  });
});
