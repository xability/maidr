/**
 * Hand-written declarations for the parts of `chatgpt.mjs` the tests import.
 * The command is plain JS so node runs it directly; keep this in sync with
 * the `export`s there.
 */
import type { JsonWebKey } from 'node:crypto';
import type { Server } from 'node:http';

export interface Credentials {
  hostId?: string;
  key?: string;
  clientId?: string;
  subject?: string;
  email?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
}

export class PlanError extends Error {
  public constructor(code: string, message: string);
  public code: string;
}

export class CredentialStore {
  public constructor(directory: string);
  public readonly path: string;
  public data: Credentials;
  public load(): Promise<Credentials>;
  public save(changes: Credentials): Promise<void>;
}

export interface Question {
  model: string;
  instructions?: string;
  input: unknown[];
}

export class ChatGptAccount {
  public constructor(store: CredentialStore, request?: (url: string, init?: RequestInit) => Promise<Response>);
  public readonly isSignedIn: boolean;
  public signIn(open: (url: string) => unknown): Promise<void>;
  public signOut(): Promise<boolean>;
  public forgetAccount(): Promise<void>;
  public models(): Promise<string[]>;
  public ask(question: Question, signal: AbortSignal): Promise<string>;
}

export function validateIdToken(
  token: string,
  expected: { keys: (JsonWebKey & { kid?: string })[]; clientId: string; nonce: string; now?: number },
): { sub: string; email?: string };

export function readAnswer(stream: AsyncIterable<Uint8Array>): Promise<string>;

export function createPlanServer(account: Pick<ChatGptAccount, 'models' | 'ask'>, key: string): Server;
