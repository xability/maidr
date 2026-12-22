/**
 * Lets the chat in a maidr chart use the reader's ChatGPT plan.
 *
 * OpenAI offers this to open-source apps that run on the user's own machine
 * (https://developers.openai.com/siwc/token-sharing-open-source), and rules
 * out what a web page could do on its own: the sign-in returns to a listener
 * on 127.0.0.1, and the tokens must stay out of browser storage. So this small
 * server signs in, keeps the tokens in a file only the user can read, and
 * answers the chart's chat on a local address, much as Ollama does.
 *
 * Any page can send requests to a local address, and a chart can be on any
 * page, so origins cannot tell them apart. The address carries a random key
 * instead: a page the reader has not given it to gets nothing.
 *
 * Node's own modules only, so running it installs nothing further.
 */

import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { URL, URLSearchParams } from 'node:url';

const ISSUER = 'https://auth.openai.com';
const API_URL = 'https://api.openai.com/v1';
/** What a first sign-in is made with; the callback returns the id to keep. */
const REGISTRATION_CLIENT_ID = 'dynamic_agent_client';
const APP_NAME = 'MAIDR';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const CALLBACK_PATH = '/auth/callback';
const USAGE_URL = 'https://chatgpt.com/settings/usage';

const DEFAULT_PORT = 14553;
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
const CHAT_TIMEOUT_MS = 120_000;
/** Renewed this long before it expires, so none expires on its way. */
const RENEW_BEFORE_MS = 2 * 60 * 1000;
/** A question carries the chart's data and a picture of it. */
const MAX_BODY_BYTES = 32 * 1024 * 1024;

/** Refresh errors that only a new sign-in clears. */
const SIGNED_OUT_CODES = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

/** A failure the chat explains to the reader; `code` is what maidr.js reads. */
export class PlanError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** The saved sign-in: one JSON file, readable by its owner only. */
export class CredentialStore {
  constructor(directory) {
    this.directory = directory;
    this.path = join(directory, 'chatgpt.json');
    this.data = {};
  }

  async load() {
    try {
      this.data = JSON.parse(await readFile(this.path, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw new Error(`Could not read ${this.path}: ${error.message}`);
      }
    }
    // The host id names this installation to OpenAI, and the key is part of
    // the address in the reader's settings; both have to outlive a sign-out.
    if (!this.data.hostId || !this.data.key) {
      await this.save({
        hostId: this.data.hostId ?? `urn:uuid:${randomUUID()}`,
        key: this.data.key ?? randomBytes(24).toString('base64url'),
      });
    }
    return this.data;
  }

  /** Merges the changes in, and writes the file whole or not at all. */
  async save(changes) {
    this.data = { ...this.data, ...changes };
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const temporary = `${this.path}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, this.path);
  }
}

function defaultDirectory() {
  if (process.platform === 'win32' && process.env.APPDATA) {
    return join(process.env.APPDATA, 'maidr');
  }
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'maidr');
}

/** Checks an ID token as OpenID Connect asks, and returns its claims. */
export function validateIdToken(token, { keys, clientId, nonce, now = Date.now() }) {
  const [header, payload, signature] = String(token).split('.');
  const decode = part => JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8'));
  const { alg, kid } = decode(header);
  const jwk = keys.find(key => key.kid === kid);
  const signed = alg === 'RS256' && jwk && verify(
    'RSA-SHA256',
    Buffer.from(`${header}.${payload}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(signature ?? '', 'base64url'),
  );
  if (!signed) {
    throw new Error('The sign-in answer is not signed by OpenAI.');
  }
  const claims = decode(payload);
  if (claims.iss !== ISSUER
    || ![claims.aud].flat().includes(clientId)
    || !(claims.exp * 1000 > now)
    || claims.nonce !== nonce
    || !claims.sub) {
    throw new Error('The sign-in answer does not belong to this sign-in.');
  }
  return claims;
}

/** The reader's ChatGPT account: signing in, staying signed in, asking. */
export class ChatGptAccount {
  /**
   * @param store - Where the sign-in is kept
   * @param request - `fetch`, or a stand-in for tests
   */
  constructor(store, request = fetch) {
    this.store = store;
    this.request = request;
    this.renewal = null;
  }

  get isSignedIn() {
    return Boolean(this.store.data.refreshToken);
  }

  async postForm(url, fields) {
    const response = await this.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    let body = {};
    try {
      body = JSON.parse(text);
    } catch {
      // Revocation answers with nothing, and an outage with a page of HTML.
    }
    return { response, body };
  }

  tokenFields(body) {
    return {
      accessToken: body.access_token,
      // Rotates: the old one stops working once a new one is issued.
      refreshToken: body.refresh_token ?? this.store.data.refreshToken,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    };
  }

  /**
   * Signs in through the browser.
   * @param open - Shows the reader the sign-in page
   */
  async signIn(open) {
    const saved = this.store.data;
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');

    const listener = await listenForCallback(state);
    let callback;
    try {
      const url = new URL(`${ISSUER}/api/accounts/authorize`);
      url.search = new URLSearchParams({
        client_id: saved.clientId ?? REGISTRATION_CLIENT_ID,
        ...(saved.clientId ? {} : { agent_name_hint: APP_NAME }),
        ...(saved.email ? { login_hint: saved.email } : {}),
        ext_agent_host_id: saved.hostId,
        response_type: 'code',
        redirect_uri: listener.redirectUri,
        scope: SCOPES,
        resource: API_URL,
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      }).toString();
      await open(url.href);
      callback = await listener.result;
    } finally {
      listener.close();
    }

    const clientId = callback.get('client_id') ?? saved.clientId;
    if (!clientId || clientId === REGISTRATION_CLIENT_ID) {
      throw new Error('OpenAI did not finish registering MAIDR. Please try again.');
    }
    if (saved.clientId && clientId !== saved.clientId) {
      throw new Error('OpenAI answered for another registration. Please try again.');
    }

    const { response, body } = await this.postForm(`${ISSUER}/api/accounts/oauth/token`, {
      grant_type: 'authorization_code',
      client_id: clientId,
      code: callback.get('code') ?? '',
      code_verifier: verifier,
      redirect_uri: listener.redirectUri,
      resource: API_URL,
    });
    if (!response.ok) {
      throw new Error(`OpenAI did not complete the sign-in (${response.status}). Please try again.`);
    }

    const jwks = await this.request(`${ISSUER}/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!jwks.ok) {
      throw new Error(`Could not check the sign-in with OpenAI (${jwks.status}). Please try again.`);
    }
    const claims = validateIdToken(body.id_token, { keys: (await jwks.json()).keys, clientId, nonce });
    if (saved.subject && saved.subject !== claims.sub) {
      throw new Error('That is a different ChatGPT account from the one saved here. '
        + 'To change accounts, run the command with --another-account.');
    }

    const identity = { clientId, subject: claims.sub, email: claims.email };
    if (!String(body.scope ?? '').split(/\s+/).includes(PLAN_SCOPE)) {
      // The registration is kept, so the next try asks the same client again.
      await this.store.save(identity);
      throw new Error('You signed in without letting MAIDR use your ChatGPT plan, so the chat cannot use it. '
        + 'Run the command again to allow it, or enter an API key in the chart\'s settings instead.');
    }
    await this.store.save({ ...identity, ...this.tokenFields(body) });
  }

  /** Forgets the tokens. The registration stays, for the next sign-in. */
  async signOut() {
    const { refreshToken, clientId } = this.store.data;
    let revoked = true;
    if (refreshToken) {
      try {
        const { response } = await this.postForm(`${ISSUER}/api/accounts/oauth/revoke`, {
          token: refreshToken,
          token_type_hint: 'refresh_token',
          client_id: clientId,
        });
        revoked = response.ok;
      } catch {
        revoked = false;
      }
    }
    await this.forgetTokens();
    return revoked;
  }

  /** Forgets which account this was, so that another can sign in. */
  async forgetAccount() {
    await this.store.save({ clientId: undefined, subject: undefined, email: undefined });
  }

  async forgetTokens() {
    await this.store.save({ accessToken: undefined, refreshToken: undefined, expiresAt: undefined });
  }

  async accessToken() {
    const { accessToken, expiresAt } = this.store.data;
    if (accessToken && expiresAt - RENEW_BEFORE_MS > Date.now()) {
      return accessToken;
    }
    // One at a time: the refresh token rotates, so a second renewal with the
    // same one would end the session.
    this.renewal ??= this.renew().finally(() => {
      this.renewal = null;
    });
    return this.renewal;
  }

  async renew() {
    const { refreshToken, clientId } = this.store.data;
    if (!refreshToken) {
      throw new PlanError('signed_out', 'Signed out of ChatGPT.');
    }
    const { response, body } = await this.postForm(`${ISSUER}/api/accounts/oauth/token`, {
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: refreshToken,
      resource: API_URL,
    });
    if (!response.ok) {
      const code = typeof body.error === 'string' ? body.error : body.error?.code;
      if (SIGNED_OUT_CODES.has(code)) {
        await this.forgetTokens();
        throw new PlanError('signed_out', 'The ChatGPT sign-in has ended.');
      }
      // Anything else may pass, so the sign-in is kept.
      throw new PlanError('unavailable', `OpenAI answered ${response.status} to renewing the sign-in.`);
    }
    await this.store.save(this.tokenFields(body));
    return this.store.data.accessToken;
  }

  /** Calls the API as the reader, renewing a token it no longer accepts once. */
  async callApi(path, init) {
    const call = async () => this.request(`${API_URL}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${await this.accessToken()}` },
    });
    const response = await call();
    if (response.status !== 401) {
      return response;
    }
    // Disconnected in ChatGPT, perhaps: only the renewal can tell, and it
    // clears the sign-in when that is so.
    this.store.data.expiresAt = 0;
    return call();
  }

  /** The models this account may use, in OpenAI's order. */
  async models() {
    const response = await this.callApi('/models', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) {
      throw await planErrorOf(response);
    }
    const { models = [] } = await response.json();
    return models.filter(model => model.visibility === 'list').map(model => model.slug);
  }

  /**
   * Asks one question and waits for the whole answer.
   * The question is `{ model, instructions, input }` of the Responses API, and
   * `signal` aborts when the chart stops waiting.
   */
  async ask({ model, instructions, input }, signal) {
    const response = await this.callApi('/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Both are required of plan requests.
      body: JSON.stringify({ model, instructions, input, store: false, stream: true }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]),
    });
    if (!response.ok) {
      throw await planErrorOf(response);
    }
    return readAnswer(response.body);
  }
}

/** Maps OpenAI's error codes to the ones the chat has words for. */
function toPlanError(status, code, message) {
  if (code === 'subscription_sharing_usage_limit_exceeded') {
    return new PlanError('usage_limit', message);
  }
  if (code === 'subscription_sharing_user_not_eligible') {
    return new PlanError('not_eligible', message);
  }
  if (status === 401 || status >= 500) {
    return new PlanError('unavailable', message);
  }
  return new PlanError('other', message);
}

async function planErrorOf(response) {
  const text = await response.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch {
    // Not every refusal is JSON.
  }
  const message = body.error?.message ?? body.detail;
  return toPlanError(
    response.status,
    body.error?.code,
    typeof message === 'string' ? message : `OpenAI answered ${response.status}.`,
  );
}

/** Collects the text of a streamed answer; only a completed one counts. */
export async function readAnswer(stream) {
  const decoder = new TextDecoder();
  let buffered = '';
  let answer = '';
  for await (const chunk of stream) {
    buffered += decoder.decode(chunk, { stream: true });
    const lines = buffered.split('\n');
    buffered = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:') || line.includes('[DONE]')) {
        continue;
      }
      const event = JSON.parse(line.slice('data:'.length));
      if (event.type === 'response.output_text.delta') {
        answer += event.delta;
      } else if (event.type === 'response.completed') {
        return answer;
      } else if (event.type === 'response.failed' || event.type === 'error') {
        const error = event.response?.error ?? event.error ?? event;
        throw toPlanError(0, error.code, error.message ?? 'OpenAI could not answer.');
      } else if (event.type === 'response.incomplete') {
        throw new PlanError('other', 'The answer was cut short.');
      }
    }
  }
  throw new PlanError('unavailable', 'The connection to OpenAI ended before the answer did.');
}

/** Waits on 127.0.0.1 for the browser to come back from OpenAI. */
async function listenForCallback(state) {
  let settle;
  const result = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  // `open` may fail before anyone awaits the result.
  result.catch(() => {});

  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname !== CALLBACK_PATH || url.searchParams.get('state') !== state) {
      response.writeHead(404).end();
      return;
    }
    const denied = url.searchParams.get('error');
    const message = denied
      ? 'MAIDR was not connected. You can close this tab.'
      : 'Almost done. You can close this tab and return to the terminal.';
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Connection': 'close' });
    response.end(`<!doctype html><html lang="en"><title>MAIDR</title><main><h1>MAIDR</h1><p>${message}</p></main></html>`);
    if (denied) {
      settle.reject(new Error(denied === 'access_denied'
        ? 'The sign-in was declined, so nothing was connected.'
        : 'OpenAI could not sign you in. Please try again.'));
    } else {
      settle.resolve(url.searchParams);
    }
  });
  await listen(server, 0);
  const timer = setTimeout(
    () => settle.reject(new Error('Nobody signed in within ten minutes. Run the command again to retry.')),
    SIGN_IN_TIMEOUT_MS,
  );
  return {
    redirectUri: `http://127.0.0.1:${server.address().port}${CALLBACK_PATH}`,
    result,
    close: () => {
      clearTimeout(timer);
      server.close();
    },
  };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    // Never on another interface: the address is for this machine alone.
    server.listen(port, '127.0.0.1', resolve);
  });
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new PlanError('other', 'The question is too large.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new PlanError('other', 'The question could not be read.');
  }
}

function sameKey(given, key) {
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(key));
}

/**
 * The server the chart's chat talks to:
 *   GET  /<key>/models  -> { models: string[] }
 *   POST /<key>/chat    -> { text } , from { model, instructions, input }
 * A failure OpenAI reported is answered 200 with `{ error: { code, message } }`,
 * since maidr.js reads the body of a successful answer only.
 */
export function createPlanServer(account, key) {
  return createServer(async (request, response) => {
    const origin = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    const reply = (status, body) => {
      response.writeHead(status, { ...origin, 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };

    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        ...origin,
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        // Chrome asks this before a public page may reach a local address.
        'Access-Control-Allow-Private-Network': 'true',
      });
      response.end();
      return;
    }

    const [, given = '', route] = (request.url ?? '').split('/');
    if (!sameKey(given, key)) {
      reply(403, { error: { code: 'wrong_address', message: 'Unknown address.' } });
      return;
    }

    const stopped = new AbortController();
    response.on('close', () => stopped.abort());
    try {
      if (request.method === 'GET' && route === 'models') {
        reply(200, { models: await account.models() });
      } else if (request.method === 'POST' && route === 'chat') {
        reply(200, { text: await account.ask(await readBody(request), stopped.signal) });
      } else {
        reply(404, { error: { code: 'other', message: 'Not found.' } });
      }
    } catch (error) {
      if (stopped.signal.aborted) {
        return;
      }
      const known = error instanceof PlanError;
      if (error.code === 'signed_out') {
        console.log('The ChatGPT sign-in has ended. Stop this command and run it again to sign in.');
      }
      reply(200, {
        error: {
          code: known ? error.code : 'unavailable',
          message: known ? error.message : 'Could not reach OpenAI.',
        },
      });
    }
  });
}

function openInBrowser(url) {
  const [command, args] = {
    darwin: ['open', [url]],
    win32: ['rundll32', ['url.dll,FileProtocolHandler', url]],
  }[process.platform] ?? ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  // No browser to open: the address is printed as well.
  child.on('error', () => {});
  child.unref();
}

/** Runs `npx maidr chatgpt`. */
export async function runChatGpt(args) {
  const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('--port takes a number from 1 to 65535.');
  }
  const store = new CredentialStore(defaultDirectory());
  await store.load();
  const account = new ChatGptAccount(store);

  if (args.includes('--sign-out')) {
    const revoked = await account.signOut();
    console.log('Signed out of ChatGPT on this computer.');
    if (!revoked) {
      console.log('OpenAI could not be told. To be sure, disconnect MAIDR in ChatGPT, under Settings.');
    }
    return;
  }

  if (args.includes('--another-account')) {
    await account.signOut();
    await account.forgetAccount();
  }

  // Bound before signing in, so a port in use is reported before the reader
  // has gone through the browser.
  const server = createPlanServer(account, store.data.key);
  try {
    await listen(server, port);
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      throw new Error(`Port ${port} is in use. If this command is already running in another window, use that one; `
        + 'otherwise choose another port with --port.');
    }
    throw error;
  }

  try {
    if (!account.isSignedIn) {
      console.log('Continue with ChatGPT: sign in and let MAIDR use your ChatGPT plan.');
      console.log('When you ask about a chart, its data and picture and your question go to OpenAI.');
      await account.signIn((url) => {
        if (args.includes('--no-browser')) {
          console.log(`Open this address in your browser:\n${url}`);
        } else {
          console.log(`Your browser is opening. If it does not, open this address:\n${url}`);
          openInBrowser(url);
        }
      });
    }
  } catch (error) {
    server.close();
    throw error;
  }

  console.log(`\nUsing the ChatGPT plan of ${store.data.email ?? 'your account'}. Manage usage: ${USAGE_URL}`);
  console.log('\nIn the chart, open Settings (Ctrl + comma, or Command + comma on a Mac), go to the AI tab,');
  console.log('turn on ChatGPT plan, and paste this connection address:');
  console.log(`\nhttp://127.0.0.1:${port}/${store.data.key}\n`);
  console.log('Keep the address to yourself, and keep this window open while you use the chat. Ctrl + C stops it.');
}
