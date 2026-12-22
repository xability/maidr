import type { PayloadAction } from '@reduxjs/toolkit';
import type { AudioService } from '@service/audio';
import type { ChatService } from '@service/chat';
import type { Suggestion } from '@type/chat';
import type { ChatTurn, Llm, Message, SelectedModel } from '@type/llm';
import type { AppStore, RootState } from '../store';
import { createSlice } from '@reduxjs/toolkit';
import { getValidVersion, MODEL_VERSIONS } from '@service/modelVersions';
import { t } from '@util/i18n';
import { getModelDisplayName } from '@util/llm';
import { AbstractViewModel } from './viewModel';

/**
 * Represents the state of the chat interface.
 */
export interface ChatState {
  messages: Message[];
  suggestions: Suggestion[];
}

const initialState: ChatState = {
  messages: [],
  suggestions: [],
};

/**
 * Distinguishes ids minted within the same millisecond.
 *
 * These used to be `Date.now()` alone, which is unique only if no two are
 * created in the same tick — a bound nothing enforces, and one that anything
 * adding two messages programmatically crosses. What made it matter is that
 * #704 derives each message's DOM id scope from its message id, so two
 * messages sharing one share a scope: their footnote ids collide again, and a
 * reference resolves to the first match in document order, which is the other
 * message's note. Everything still renders, so the failure is silent.
 */
let sequence = 0;

/**
 * A unique id for a message or a suggestion.
 *
 * The timestamp is kept for readability and ordering in devtools; the sequence
 * is what actually carries the uniqueness, being monotonic for the life of the
 * page. `kind` leads because `MessageBubble` distinguishes system messages by
 * it (`message.id.startsWith('system-')`).
 * @param kind - The id's leading segment.
 * @returns An id no other call can produce.
 */
function nextId(kind: string): string {
  sequence += 1;
  return `${kind}-${Date.now()}-${sequence}`;
}

/**
 * Whether a message is the response a provider is about to fill in.
 *
 * It goes by the question's id when there is one. The timestamp has only
 * millisecond resolution, so two questions sent within one share it, and
 * matching on it would write the second answer into the first question's
 * response. The timestamp remains the fallback for a response added without
 * an id.
 * @param message - A message in the transcript.
 * @param target - The provider, and the question or timestamp it answers.
 * @param target.model - The provider.
 * @param target.timestamp - When the question was asked.
 * @param target.questionId - The id of the question, when known.
 * @returns True if the message is that response.
 */
function isResponseTo(
  message: Message,
  target: { model: Llm; timestamp: string; questionId?: string },
): boolean {
  if (message.model !== target.model) {
    return false;
  }
  return target.questionId !== undefined
    ? message.questionId === target.questionId
    : message.timestamp === target.timestamp;
}

const chatSlice = createSlice({
  name: 'chat',
  initialState,
  reducers: {
    // The three that add a message mint its id in `prepare` rather than in the
    // reducer. `rules/viewmodel.md` asks reducers to assign the payload and
    // nothing more, and an id is the one thing here that cannot come from the
    // caller — so it is generated where Redux Toolkit puts non-determinism,
    // leaving each reducer pure. The action creators' signatures are unchanged.
    addUserMessage: {
      reducer: (state, action: PayloadAction<{ id: string; text: string; timestamp: string; positionText?: string }>) => {
        state.messages.push({
          id: action.payload.id,
          text: action.payload.text,
          isUser: true,
          timestamp: action.payload.timestamp,
          status: 'SUCCESS',
          positionText: action.payload.positionText,
        });
      },
      prepare: (message: { text: string; timestamp: string; positionText?: string }) => ({
        payload: { ...message, id: nextId('msg') },
      }),
    },
    addSystemMessage: {
      reducer: (state, action: PayloadAction<{ id: string; text: string; timestamp: string; modelSelections?: SelectedModel[]; isWelcomeMessage?: boolean }>) => {
        state.messages.push({
          id: action.payload.id,
          text: action.payload.text,
          isUser: false,
          timestamp: action.payload.timestamp,
          status: 'SUCCESS',
          modelSelections: action.payload.modelSelections,
          isWelcomeMessage: action.payload.isWelcomeMessage,
        });
      },
      prepare: (message: { text: string; timestamp: string; modelSelections?: SelectedModel[]; isWelcomeMessage?: boolean }) => ({
        payload: { ...message, id: nextId('system') },
      }),
    },
    addPendingResponse: {
      reducer: (state, action: PayloadAction<{ id: string; model: Llm; timestamp: string; text: string; questionId?: string }>) => {
        state.messages.push({
          id: action.payload.id,
          text: action.payload.text,
          isUser: false,
          model: action.payload.model,
          timestamp: action.payload.timestamp,
          status: 'PENDING',
          questionId: action.payload.questionId,
        });
      },
      // The model stays in the id, where it has always been, because it is what
      // makes a pending response identifiable in devtools. The placeholder text
      // is rendered here too: it depends on the active language, which is
      // state the reducer must not read.
      prepare: (response: { model: Llm; timestamp: string; questionId?: string }) => ({
        payload: {
          ...response,
          id: `${nextId('resp')}-${response.model}`,
          text: t('llm.processing'),
        },
      }),
    },
    // The image goes on after the message: rasterising the plot takes a while,
    // and the question should appear in the transcript the moment it is sent.
    attachMessageImage: (state, action: PayloadAction<{ id: string; image: string }>) => {
      const message = state.messages.find(m => m.id === action.payload.id);
      if (message) {
        message.image = action.payload.image;
      }
    },
    updateResponse: (state, action: PayloadAction<{ model: Llm; data: string; timestamp: string; questionId?: string }>) => {
      const message = state.messages.find(m => isResponseTo(m, action.payload));
      if (message) {
        message.text = action.payload.data;
        message.status = 'SUCCESS';
      }
    },
    updateError: {
      reducer: (state, action: PayloadAction<{ model: Llm; text: string; timestamp: string; questionId?: string }>) => {
        const message = state.messages.find(m => isResponseTo(m, action.payload));
        if (message) {
          message.text = action.payload.text;
          message.status = 'FAILED';
        }
      },
      // Rendered before dispatch for the same reason as the pending text above.
      prepare: (failure: { model: Llm; error: string; timestamp: string; questionId?: string }) => ({
        payload: {
          model: failure.model,
          timestamp: failure.timestamp,
          questionId: failure.questionId,
          text: t('llm.messageError', { error: failure.error }),
        },
      }),
    },
    updateSuggestions: (state, action: PayloadAction<Suggestion[]>) => {
      state.suggestions = action.payload;
    },
    updateWelcomeMessage: (state, action: PayloadAction<{ text: string; modelSelections?: SelectedModel[] }>) => {
      // Find the welcome message (first system message with isWelcomeMessage flag)
      const welcomeMessageIndex = state.messages.findIndex(msg => msg.isWelcomeMessage);
      if (welcomeMessageIndex !== -1) {
        state.messages[welcomeMessageIndex].text = action.payload.text;
        if (action.payload.modelSelections) {
          state.messages[welcomeMessageIndex].modelSelections = action.payload.modelSelections;
        }
      }
    },
    reset() {
      return initialState;
    },
  },
});
const { addUserMessage, addSystemMessage, addPendingResponse, attachMessageImage, updateResponse, updateError, updateSuggestions, updateWelcomeMessage, reset } = chatSlice.actions;

/**
 * The slice's action creators.
 *
 * Exported because the three that add a message mint the id in `prepare`, so
 * dispatching those by action type — which is how the other view model tests
 * reach their reducers — skips the only step that generates one. A test of the
 * ids has to go through the creators.
 */
export const chatActions = chatSlice.actions;

/**
 * View model for managing chat interface state and AI model interactions.
 */
export class ChatViewModel extends AbstractViewModel<ChatState> {
  private readonly chatService: ChatService;
  private readonly audioService: AudioService;

  /**
   * Creates a new ChatViewModel instance and loads the initial welcome message.
   * @param {AppStore} store - The Redux store instance.
   * @param {ChatService} chatService - The chat service for managing AI interactions.
   * @param {AudioService} audioService - The audio service for feedback sounds.
   */
  constructor(store: AppStore, chatService: ChatService, audioService: AudioService) {
    super(store);
    this.chatService = chatService;
    this.audioService = audioService;
    this.loadInitialMessage();
  }

  /**
   * Disposes the view model and resets chat state to initial values.
   */
  public override dispose(): void {
    super.dispose();
    this.store.dispatch(reset());
  }

  /**
   * Gets the current chat state from the store.
   * @returns {ChatState} The current chat state.
   */
  public get state(): ChatState {
    return this.snapshot.chat;
  }

  /**
   * Gets a read-only snapshot of the entire Redux store state.
   * @returns {Readonly<RootState>} The current root state snapshot.
   */
  private get snapshot(): Readonly<RootState> {
    return this.store.getState();
  }

  /**
   * Checks if the user can send messages based on enabled models with valid API keys.
   * @returns {boolean} True if at least one model is enabled with an API key.
   */
  public get canSend(): boolean {
    const { llm } = this.snapshot.settings;
    return Object.values(llm.models).some(model => model.enabled && model.apiKey.trim().length > 0);
  }

  /**
   * Toggles the visibility of the chat interface.
   */
  public toggle(): void {
    this.chatService.toggle();
  }

  /**
   * Retrieves data about enabled AI models including display names and versions.
   * @returns {{ enabledModels: string[]; modelSelections: SelectedModel[] }} Enabled models data.
   */
  private getEnabledModelsData(): { enabledModels: string[]; modelSelections: SelectedModel[] } {
    const llmModels = this.snapshot.settings.llm.models;

    const enabledModels = Object.entries(llmModels)
      .filter(([_, cfg]) => cfg.enabled && cfg.apiKey.trim().length > 0)
      .map(([modelKey, cfg]) => {
        const version = getValidVersion(modelKey as Llm, cfg.version);
        const versionLabel = MODEL_VERSIONS[modelKey as Llm].labels[version] ?? version;
        const displayName = getModelDisplayName(modelKey);
        return `${displayName} (${versionLabel})`;
      });

    const modelSelections = Object.entries(llmModels)
      .filter(([_, cfg]) => cfg.enabled && cfg.apiKey.trim().length > 0)
      .map(([modelKey, cfg]) => ({
        modelKey: modelKey as Llm,
        name: getModelDisplayName(modelKey),
        version: getValidVersion(modelKey as Llm, cfg.version),
      }));

    return { enabledModels, modelSelections };
  }

  /**
   * The welcome message for a set of enabled models.
   *
   * Shared by the first message and by every refresh of it, which used to
   * carry their own copy of the same two sentences.
   * @param {string[]} enabledModels - Enabled models, named and versioned.
   * @returns {string} The message to show.
   */
  private static welcomeText(enabledModels: string[]): string {
    return enabledModels.length > 0
      ? t('llm.welcome', { models: enabledModels.join(', ') })
      : t('llm.welcomeNoAgents');
  }

  /**
   * Loads the initial welcome message displaying available AI models.
   */
  public loadInitialMessage(): void {
    const timestamp = new Date().toISOString();
    const { enabledModels, modelSelections } = this.getEnabledModelsData();

    const text = ChatViewModel.welcomeText(enabledModels);

    this.store.dispatch(addSystemMessage({
      text,
      timestamp,
      modelSelections,
      isWelcomeMessage: true,
    }));
  }

  /**
   * Clears all chat messages and reloads the initial welcome message.
   */
  public refreshInitialMessage(): void {
    // Clear existing messages and reload initial message
    this.store.dispatch(reset());
    this.loadInitialMessage();
  }

  /**
   * Updates the welcome message with current enabled model information.
   */
  public updateWelcomeMessage(): void {
    const { enabledModels, modelSelections } = this.getEnabledModelsData();

    const text = ChatViewModel.welcomeText(enabledModels);

    this.store.dispatch(updateWelcomeMessage({
      text,
      modelSelections,
    }));
  }

  /**
   * Generates contextual chat suggestions based on expertise level and last message.
   * @returns {Suggestion[]} Array of suggested follow-up questions.
   */
  private generateSuggestions(): Suggestion[] {
    try {
      const lastMessage = this.state.messages[this.state.messages.length - 1];
      if (!lastMessage || lastMessage.isUser)
        return [];

      const { llm } = this.snapshot.settings;
      const expertise = llm.expertiseLevel;
      const baseSuggestions: Suggestion[] = [
        {
          id: nextId('suggestion'),
          text: t('llm.suggestionExplain'),
          type: 'clarification',
        },
        {
          id: nextId('suggestion'),
          text: t('llm.suggestionCurrentPoint'),
          type: 'analysis',
        },
        {
          id: nextId('suggestion'),
          text: t('llm.suggestionCompare'),
          type: 'analysis',
        },
      ];

      // Add expertise-specific suggestions
      if (expertise === 'advanced') {
        baseSuggestions.push(
          {
            id: nextId('suggestion'),
            text: t('llm.suggestionStatistics'),
            type: 'analysis',
          },
          {
            id: nextId('suggestion'),
            text: t('llm.suggestionOutliers'),
            type: 'analysis',
          },
        );
      }

      return baseSuggestions;
    } catch (error) {
      console.error('Error generating suggestions:', error);
      return [];
    }
  }

  /**
   * Generates and updates chat suggestions in the store.
   */
  public updateSuggestions(): void {
    const suggestions = this.generateSuggestions();
    this.store.dispatch(updateSuggestions(suggestions));
  }

  /**
   * Validates if a string is a valid expertise level.
   * @param {string} level - The expertise level to validate.
   * @returns {boolean} True if the level is valid.
   */
  private isValidExpertiseLevel(level: string): level is 'basic' | 'intermediate' | 'advanced' {
    return ['basic', 'intermediate', 'advanced'].includes(level);
  }

  /**
   * The earlier exchanges with one provider, as it should be reminded of them.
   *
   * Each provider is given its own answers: they are what it said, and the
   * conversation it is continuing. A question it never answered (still
   * pending, or failed) is left out rather than shown as an unanswered turn.
   * @param {Llm} model - The provider the history is for.
   * @returns {ChatTurn[]} The answered exchanges, oldest first.
   */
  private historyFor(model: Llm): ChatTurn[] {
    const { messages } = this.state;
    const answers = new Map(
      messages
        .filter(m => !m.isUser && m.model === model && m.status === 'SUCCESS' && m.questionId !== undefined)
        .map(m => [m.questionId, m.text]),
    );
    return messages.flatMap((question): ChatTurn[] => {
      const answer = question.isUser ? answers.get(question.id) : undefined;
      return answer === undefined
        ? []
        : [{
            timestamp: question.timestamp,
            positionText: question.positionText ?? '',
            question: question.text,
            answer,
          }];
    });
  }

  /**
   * Sends a user message to all enabled AI models and handles responses.
   * @param {string} newMessage - The message text to send.
   * @returns {Promise<void>} Promise that resolves when all responses are received.
   */
  public async sendMessage(newMessage: string): Promise<void> {
    const { llm: llmSettings } = this.snapshot.settings;
    const timestamp = new Date().toISOString();

    const enabledModels = (Object.keys(llmSettings.models) as Llm[])
      .filter(model => llmSettings.models[model].enabled && llmSettings.models[model].apiKey.trim().length > 0);

    // Frozen before anything else: the plot, its highlight and the focused
    // point's description are what the user was looking at when they asked,
    // and every provider answers against that, not against wherever the
    // cursor is by the time each request goes out.
    // With no provider enabled nothing is sent, so nothing is rasterised.
    const snapshot = enabledModels.length > 0 ? this.chatService.captureSnapshot() : undefined;

    // Read before the question is added, so the history is what came earlier.
    const histories = new Map(enabledModels.map(model => [model, this.historyFor(model)]));

    const userMessage = addUserMessage({
      text: newMessage,
      timestamp,
      positionText: snapshot?.positionText,
    });
    this.store.dispatch(userMessage);
    // Show the reader the image the AI is being given.
    void snapshot?.image.then((image) => {
      if (image) {
        this.store.dispatch(attachMessageImage({ id: userMessage.payload.id, image }));
      }
    });

    await Promise.all(enabledModels.map(async (model) => {
      const audioId = this.audioService.playWaitingTone();
      try {
        this.store.dispatch(addPendingResponse({
          model,
          timestamp,
          questionId: userMessage.payload.id,
        }));

        const config = llmSettings.models[model];
        const expertise = (llmSettings.customExpertise && ['basic', 'intermediate', 'advanced'].includes(llmSettings.customExpertise))
          ? llmSettings.customExpertise as 'basic' | 'intermediate' | 'advanced'
          : llmSettings.expertiseLevel;
        const response = await this.chatService.sendMessage(model, {
          message: newMessage,
          customInstruction: llmSettings.customInstruction,
          expertise,
          apiKey: config.apiKey,
          version: getValidVersion(model, config.version),
          snapshot,
          history: histories.get(model),
        });

        this.audioService.stop(audioId);
        if (response.error) {
          this.store.dispatch(updateError({
            model,
            error: response.error,
            timestamp,
            questionId: userMessage.payload.id,
          }));
        } else {
          this.store.dispatch(updateResponse({
            model,
            data: response.data!,
            timestamp,
            questionId: userMessage.payload.id,
          }));
          this.audioService.playCompleteTone();
          this.updateSuggestions();
        }
      } catch (error) {
        this.audioService.stop(audioId);
        this.store.dispatch(updateError({
          model,
          error: error instanceof Error ? error.message : t('llm.errorProcessing'),
          timestamp,
          questionId: userMessage.payload.id,
        }));
      }
    }));
  }
}

export default chatSlice.reducer;
