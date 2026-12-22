import type { AddressInfo, Server } from 'node:net';
import { Buffer } from 'node:buffer';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ChatGptAccount, createPlanServer, CredentialStore, PlanError, readAnswer } from '../../bin/chatgpt.mjs';

/**
 * Guards `npx maidr chatgpt`, which holds a reader's ChatGPT sign-in.
 *
 * OpenAI is played by the `openAi` stand-in below, following
 * https://developers.openai.com/siwc/token-sharing-open-source: the sign-in
 * runs in full, with a listener on 127.0.0.1 and an ID token signed by a real
 * RSA key, so what is checked is the protocol and not a mock of it.
 *
 * An `esm-test` because the command is plain ESM that the CommonJS project
 * cannot load.
 */

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PLAN_SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';

function idToken(claims: object, key = privateKey): string {
  const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const content = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode(claims)}`;
  return `${content}.${sign('RSA-SHA256', Buffer.from(content), key).toString('base64url')}`;
}

function events(...list: object[]): string {
  return list.map(event => `event: x\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

interface Call { url: string; form: URLSearchParams; init: RequestInit }

/** OpenAI, as the command sees it. Tests change its fields to misbehave. */
// eslint-disable-next-line ts/explicit-function-return-type -- it is what `ReturnType` below names
function openAi() {
  const calls: Call[] = [];
  const fake = {
    calls,
    scope: PLAN_SCOPES,
    claims: {} as object,
    signingKey: privateKey,
    authorize: new URLSearchParams(),
    refresh: () => Response.json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }),
    api: (_token: string) => Response.json({ models: [] }),
    callsTo: (path: string) => calls.filter(call => call.url.endsWith(path)),
    async request(url: string, init: RequestInit = {}): Promise<Response> {
      const form = new URLSearchParams(typeof init.body === 'string' ? init.body : '');
      calls.push({ url, form, init });
      if (url.endsWith('/jwks.json')) {
        return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
      }
      if (url.endsWith('/oauth/revoke')) {
        return new Response('');
      }
      if (url.endsWith('/oauth/token')) {
        if (form.get('grant_type') === 'refresh_token') {
          return fake.refresh();
        }
        return Response.json({
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          expires_in: 3600,
          scope: fake.scope,
          id_token: idToken({
            iss: 'https://auth.openai.com',
            aud: 'oaiapp_1',
            exp: Date.now() / 1000 + 600,
            nonce: fake.authorize.get('nonce'),
            sub: 'user-1',
            email: 'reader@example.com',
            ...fake.claims,
          }, fake.signingKey),
        });
      }
      return fake.api(new Headers(init.headers).get('authorization') ?? '');
    },
    /** The reader's browser: approves, and comes back to the listener. */
    async approve(url: string, answer: Record<string, string> = {}): Promise<void> {
      fake.authorize = new URL(url).searchParams;
      const back = new URL(fake.authorize.get('redirect_uri')!);
      back.search = new URLSearchParams({
        code: 'code-1',
        state: fake.authorize.get('state')!,
        client_id: 'oaiapp_1',
        ...answer,
      }).toString();
      await fetch(back);
    },
  };
  return fake;
}

let directory: string;
let store: CredentialStore;
let fake: ReturnType<typeof openAi>;
let account: ChatGptAccount;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'maidr-chatgpt-'));
  store = new CredentialStore(join(directory, 'maidr'));
  await store.load();
  fake = openAi();
  account = new ChatGptAccount(store, fake.request);
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('signing in', () => {
  it('registers, exchanges the code with PKCE and saves the sign-in', async () => {
    await account.signIn(url => fake.approve(url));

    const asked = Object.fromEntries(fake.authorize);
    expect(asked).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'MAIDR',
      ext_agent_host_id: store.data.hostId,
      scope: PLAN_SCOPES,
      resource: 'https://api.openai.com/v1',
      code_challenge_method: 'S256',
    });
    expect(asked.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);

    const [{ form }] = fake.callsTo('/oauth/token');
    expect(Object.fromEntries(form)).toMatchObject({
      client_id: 'oaiapp_1',
      code: 'code-1',
      redirect_uri: asked.redirect_uri,
    });
    expect(createHash('sha256').update(form.get('code_verifier')!).digest('base64url')).toBe(asked.code_challenge);
    expect(account.isSignedIn).toBe(true);
    expect(store.data.email).toBe('reader@example.com');
  });

  it('keeps the sign-in in a file only its owner can read', async () => {
    await account.signIn(url => fake.approve(url));
    expect(JSON.parse(await readFile(store.path, 'utf8')).refreshToken).toBe('refresh-1');
    if (process.platform !== 'win32') {
      expect((await stat(store.path)).mode & 0o777).toBe(0o600);
    }
  });

  it('returns with the registration it already has, and the same address key', async () => {
    const { key, hostId } = store.data;
    await account.signIn(url => fake.approve(url));
    expect(await account.signOut()).toBe(true);
    expect(fake.callsTo('/oauth/revoke')[0].form.get('token')).toBe('refresh-1');
    expect(account.isSignedIn).toBe(false);

    await account.signIn(url => fake.approve(url));
    expect(fake.authorize.get('client_id')).toBe('oaiapp_1');
    expect(fake.authorize.has('agent_name_hint')).toBe(false);
    expect(store.data).toMatchObject({ key, hostId });
  });

  it('refuses another account until told to change', async () => {
    await account.signIn(url => fake.approve(url));
    fake.claims = { sub: 'user-2' };
    await expect(account.signIn(url => fake.approve(url))).rejects.toThrow('--another-account');
    await account.forgetAccount();
    await account.signIn(url => fake.approve(url));
    expect(store.data.subject).toBe('user-2');
  });

  it('stops when the reader declines', async () => {
    await expect(account.signIn(url => fake.approve(url, { error: 'access_denied' }))).rejects.toThrow('declined');
    expect(fake.calls).toHaveLength(0);
  });

  it('stops when the plan was not included', async () => {
    fake.scope = 'openid profile email';
    await expect(account.signIn(url => fake.approve(url))).rejects.toThrow('without letting MAIDR use');
    expect(account.isSignedIn).toBe(false);
  });

  it('ignores a callback that is not from this sign-in', async () => {
    await account.signIn(async (url) => {
      await fake.approve(url, { state: 'forged', code: 'theirs' });
      await fake.approve(url);
    });
    expect(fake.callsTo('/oauth/token')[0].form.get('code')).toBe('code-1');
  });

  it.each([
    ['another nonce', { nonce: 'other' }],
    ['another audience', { aud: 'oaiapp_2' }],
    ['another issuer', { iss: 'https://example.com' }],
    ['an expired token', { exp: 1 }],
  ])('refuses an ID token with %s', async (_, claims) => {
    fake.claims = claims;
    await expect(account.signIn(url => fake.approve(url))).rejects.toThrow('does not belong');
    expect(account.isSignedIn).toBe(false);
  });

  it('refuses an ID token OpenAI did not sign', async () => {
    fake.signingKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    await expect(account.signIn(url => fake.approve(url))).rejects.toThrow('not signed by OpenAI');
  });
});

describe('using the plan', () => {
  const ask = (): Promise<string> => account.ask(
    { model: 'gpt-x', instructions: 'Be brief', input: [{ role: 'user', content: 'Hi' }] },
    new AbortController().signal,
  );

  beforeEach(async () => {
    await account.signIn(url => fake.approve(url));
  });

  it('lists the models meant for display, in order', async () => {
    fake.api = () => Response.json({
      models: [
        { slug: 'b', visibility: 'list' },
        { slug: 'hidden', visibility: 'hide' },
        { slug: 'a', visibility: 'list' },
      ],
    });
    expect(await account.models()).toEqual(['b', 'a']);
  });

  it('asks with what plan requests require and returns the whole answer', async () => {
    fake.api = () => new Response(events(
      { type: 'response.output_text.delta', delta: '막대가 ' },
      { type: 'response.output_text.delta', delta: 'rises.' },
      { type: 'response.completed' },
    ));
    expect(await ask()).toBe('막대가 rises.');
    const { init } = fake.callsTo('/responses')[0];
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'gpt-x',
      instructions: 'Be brief',
      input: [{ role: 'user', content: 'Hi' }],
      store: false,
      stream: true,
    });
  });

  it('renews an expiring token once for requests made together', async () => {
    store.data.expiresAt = Date.now() + 1000;
    await Promise.all([account.models(), account.models()]);
    const renewals = fake.callsTo('/oauth/token').filter(call => call.form.get('grant_type') === 'refresh_token');
    expect(renewals).toHaveLength(1);
    expect(renewals[0].form.get('refresh_token')).toBe('refresh-1');
    expect(JSON.parse(await readFile(store.path, 'utf8')).refreshToken).toBe('refresh-2');
  });

  it('renews and retries when a token is refused early', async () => {
    fake.api = token => token === 'Bearer access-2'
      ? Response.json({ models: [{ slug: 'a', visibility: 'list' }] })
      : Response.json({ detail: 'no' }, { status: 401 });
    expect(await account.models()).toEqual(['a']);
  });

  it('signs out only when OpenAI says the session is over', async () => {
    store.data.expiresAt = 0;
    fake.refresh = () => new Response('<html>', { status: 502 });
    await expect(account.models()).rejects.toMatchObject({ code: 'unavailable' });
    expect(account.isSignedIn).toBe(true);

    fake.refresh = () => Response.json({ error: 'invalid_grant' }, { status: 400 });
    await expect(account.models()).rejects.toMatchObject({ code: 'signed_out' });
    expect(account.isSignedIn).toBe(false);
  });

  it.each([
    [429, 'subscription_sharing_usage_limit_exceeded', 'usage_limit'],
    [403, 'subscription_sharing_user_not_eligible', 'not_eligible'],
    [503, 'subscription_sharing_usage_unavailable', 'unavailable'],
    [400, 'subscription_sharing_unsupported_capability', 'other'],
  ])('names a %i %s', async (status, code, expected) => {
    fake.api = () => Response.json({ error: { code, message: 'm' } }, { status });
    await expect(ask()).rejects.toMatchObject({ code: expected });
  });

  it('names a limit reached while answering', async () => {
    fake.api = () => new Response(events(
      { type: 'response.output_text.delta', delta: 'The ' },
      { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'm' } } },
    ));
    await expect(ask()).rejects.toMatchObject({ code: 'usage_limit' });
  });

  it('does not pass off a broken-off answer as whole', async () => {
    fake.api = () => new Response(events({ type: 'response.output_text.delta', delta: 'The ' }));
    await expect(ask()).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('readAnswer', () => {
  it('reads events split anywhere, inside a character too', async () => {
    const bytes = new TextEncoder().encode(events(
      { type: 'response.output_text.delta', delta: '차트' },
      { type: 'response.completed' },
    ));
    async function* single(): AsyncGenerator<Uint8Array> {
      for (const byte of bytes) {
        yield Uint8Array.of(byte);
      }
    }
    expect(await readAnswer(single())).toBe('차트');
  });
});

describe('the address the chart connects to', () => {
  const KEY = 'k'.repeat(32);
  let server: Server;
  let base: string;
  let asked: unknown[];
  let answer: () => Promise<string>;

  beforeEach(async () => {
    asked = [];
    answer = async () => 'Rising.';
    server = createPlanServer({
      models: async () => ['a'],
      ask: async (question) => {
        asked.push(question);
        return answer();
      },
    }, KEY);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise(resolve => server.close(resolve));
  });

  const chat = (key: string, body = '{"model":"a","input":[]}'): Promise<Response> =>
    fetch(`${base}/${key}/chat`, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });

  it('answers a page that has the address', async () => {
    expect(await (await fetch(`${base}/${KEY}/models`)).json()).toEqual({ models: ['a'] });
    const response = await chat(KEY);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(await response.json()).toEqual({ text: 'Rising.' });
  });

  it.each(['', 'wrong', `${KEY}x`])('gives a page with the key "%s" nothing', async (key) => {
    expect((await chat(key)).status).toBe(403);
    expect(asked).toEqual([]);
  });

  it('lets a public page through the browser\'s preflight', async () => {
    const response = await fetch(`${base}/${KEY}/chat`, { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-headers')).toBe('Content-Type');
    expect(response.headers.get('access-control-allow-private-network')).toBe('true');
  });

  it('passes a failure on by its code, and hides an unexpected one', async () => {
    answer = async () => {
      throw new PlanError('usage_limit', 'm');
    };
    expect(await (await chat(KEY)).json()).toEqual({ error: { code: 'usage_limit', message: 'm' } });
    answer = async () => {
      throw new Error('secret detail');
    };
    expect(await (await chat(KEY)).text()).not.toContain('secret detail');
  });

  it('refuses a body that is not JSON', async () => {
    expect(await (await chat(KEY, 'nope')).json()).toMatchObject({ error: { code: 'other' } });
  });
});
