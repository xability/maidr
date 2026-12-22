import { t } from '@util/i18n';

/** A failure as `npx maidr chatgpt` (bin/chatgpt.mjs) reports it. */
export interface ChatGptPlanError {
  code: string;
  message: string;
}

/**
 * Says in the reader's language what a ChatGPT plan failure means and what to
 * do about it.
 * @param error - The failure the command reported
 * @returns The message to show; the reported one where MAIDR has none
 */
export function describeChatGptError(error: ChatGptPlanError): string {
  switch (error.code) {
    case 'signed_out':
      return t('llm.errorChatGptSignedOut');
    case 'usage_limit':
      return t('llm.errorChatGptUsageLimit');
    case 'not_eligible':
      return t('llm.errorChatGptNotEligible');
    case 'unavailable':
      return t('llm.errorChatGptUnavailable');
    default:
      return error.message || t('llm.errorUnknown');
  }
}
