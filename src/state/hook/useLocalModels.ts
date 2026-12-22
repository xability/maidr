import type { Llm } from '@type/llm';
import { LlmValidationService } from '@service/llmValidation';
import { useEffect, useState } from 'react';

/**
 * Fetches the models a server on the reader's computer offers (Ollama, or
 * `npx maidr chatgpt`), so the UI can list what is actually available instead
 * of a static guess.
 * @param modelKey - The provider behind the server
 * @param address - The server's address, or null to skip fetching
 * @returns The model names, or an empty array while loading or unreachable
 */
export function useLocalModels(modelKey: Llm, address: string | null): string[] {
  const [models, setModels] = useState<string[]>([]);

  useEffect(() => {
    if (!address || !address.trim()) {
      setModels([]);
      return;
    }

    let cancelled = false;
    LlmValidationService.probeProvider(modelKey, address)
      .then(({ models: names }) => {
        if (!cancelled) {
          setModels(names);
        }
      })
      // probeProvider resolves even on failure, but guard against future
      // changes so a rejection can never surface as an unhandled promise.
      .catch(() => {
        if (!cancelled) {
          setModels([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [modelKey, address]);

  return models;
}
