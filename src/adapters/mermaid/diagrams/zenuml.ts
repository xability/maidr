/**
 * ZenUML sequence diagrams, drawn by Mermaid's `@mermaid-js/mermaid-zenuml`
 * plugin, or by Mermaid itself from version 13, which draws the same groups
 * under class names of its own.
 *
 * The plugin hands Mermaid an empty parser -- ZenUML parses its own text
 * inside `@zenuml/core` -- so there is no database to read. The text is read
 * here instead, into the same `sequence` layer a Mermaid sequence diagram
 * becomes. The grammar read is the one Mermaid documents for ZenUML:
 * participants with annotators and aliases; sync, async, creation and reply
 * messages, nested in blocks; and the fragments (`while`, `for`, `loop`,
 * `if` / `else`, `opt`, `par`, `try` / `catch` / `finally`, `critical`,
 * `section`).
 */

import type { MaidrLayer, SequenceMessage, SequenceParticipant } from '@type/grammar';
import type { DiagramContext, DiagramConversion } from '../types';
import type { Say } from '../words';
import { TraceType } from '@type/grammar';
import { all, plain, selectorsFor } from '../read';
import { sayIn, sayKnown } from '../words';
import { PARTICIPANT_KINDS } from './interactions';

/** The participant a top-level sync message comes from, as ZenUML names it. */
const STARTER = '_STARTER_';

/** The fragment keywords, and the word each is announced with. */
const FRAGMENTS: Record<string, string> = {
  while: 'loop',
  for: 'loop',
  foreach: 'loop',
  loop: 'loop',
  if: 'alt',
  opt: 'opt',
  par: 'par',
  try: 'try',
  critical: 'critical',
  section: 'section',
  ref: 'ref',
};

/** The keywords that open the next section of the fragment just closed. */
const SECTION_WORDS = ['else if', 'else', 'catch', 'finally'];

/** One frame of the block stack: a call whose body is open, or a fragment. */
type Frame
  = | { kind: 'call'; caller: string; callee: string; reply?: string }
    | { kind: 'fragment'; label: string; opener: string }
    | { kind: 'group' };

/**
 * Splits ZenUML text into statements and braces, dropping comments.
 *
 * A statement ends at a newline, a `;` or a brace; quotes protect all three,
 * so a message label may hold any of them.
 *
 * @param text - The diagram's text, without the `zenuml` keyword
 * @returns The statements, with `{` and `}` as tokens of their own
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: string | null = null;
  const flush = (): void => {
    const statement = current.trim();
    if (statement !== '') {
      tokens.push(statement);
    }
    current = '';
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quote !== null) {
      current += char;
      if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"') {
      quote = char;
      current += char;
    } else if (char === '/' && text[at + 1] === '/') {
      while (at < text.length && text[at] !== '\n') {
        at++;
      }
      flush();
    } else if (char === '\n' || char === ';') {
      flush();
    } else if (char === '{' || char === '}') {
      flush();
      tokens.push(char);
    } else {
      current += char;
    }
  }
  flush();
  return tokens;
}

/**
 * A name with its quotes removed.
 *
 * @param name - The name as written
 * @returns The name
 */
function unquote(name: string): string {
  return name.trim().replace(/^"(.*)"$/, '$1');
}

/**
 * Where a string occurs outside double quotes and brackets, or -1.
 *
 * @param text - Where to look
 * @param what - What to find
 * @returns Its index
 */
function indexOutside(text: string, what: string): number {
  let quoted = false;
  let depth = 0;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (!quoted && depth === 0 && text.startsWith(what, at)) {
      return at;
    }
    if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && (char === '(' || char === '[' || char === '<')) {
      depth++;
    } else if (!quoted && (char === ')' || char === ']' || char === '>') && depth > 0 && text[at - 1] !== '-') {
      depth--;
    }
  }
  return -1;
}

/**
 * A keyword and its parenthesised condition: `while(ready)` or `opt`.
 *
 * @param statement - The statement
 * @returns The lower-cased keyword and the condition, when the statement is one
 */
function keywordOf(statement: string): { keyword: string; condition: string } | null {
  const lower = statement.toLowerCase();
  for (const word of [...SECTION_WORDS, ...Object.keys(FRAGMENTS)]) {
    if (!lower.startsWith(word)) {
      continue;
    }
    const rest = statement.slice(word.length).trim();
    if (rest === '') {
      return { keyword: word, condition: '' };
    }
    if (rest.startsWith('(') && rest.endsWith(')')) {
      return { keyword: word, condition: plain(rest.slice(1, -1)) };
    }
  }
  return null;
}

/** A message read off a statement. */
interface Call {
  /** The variable its reply is assigned to, when there is one. */
  assigned?: string;
  caller?: string;
  target: string;
  text: string;
  creates: boolean;
}

/**
 * Reads a sync or creation message:
 * `[Type] [var =] [Caller->] Target.method(args)` or `[var =] new Target(args)`.
 *
 * @param statement - The statement
 * @returns The message, or null when the statement is not one
 */
function callOf(statement: string): Call | null {
  let rest = statement;
  let assigned: string | undefined;
  const equals = indexOutside(rest, '=');
  if (equals > 0 && rest[equals + 1] !== '=' && !rest.slice(0, equals).includes('->')) {
    const left = rest.slice(0, equals).trim().split(/\s+/);
    assigned = left[left.length - 1];
    rest = rest.slice(equals + 1).trim();
  }
  let caller: string | undefined;
  const arrow = indexOutside(rest, '->');
  if (arrow > 0) {
    caller = unquote(rest.slice(0, arrow));
    rest = rest.slice(arrow + 2).trim();
  }
  if (/^new\s/i.test(rest)) {
    const body = rest.slice(3).trim();
    const paren = body.indexOf('(');
    const target = unquote(paren < 0 ? body : body.slice(0, paren));
    return target ? { assigned, caller, target, text: `new ${body}`, creates: true } : null;
  }
  const paren = indexOutside(rest, '(');
  const head = paren < 0 ? rest : rest.slice(0, paren);
  const dot = head.lastIndexOf('.');
  if (dot <= 0 || /\s/.test(head.slice(dot + 1)) || (paren >= 0 && !rest.endsWith(')'))) {
    return null;
  }
  const target = unquote(head.slice(0, dot));
  const method = head.slice(dot + 1);
  if (!target || !method || /\s/.test(target.replace(/^".*"$/, ''))) {
    return null;
  }
  return { assigned, caller, target, text: `${method}${paren < 0 ? '' : rest.slice(paren)}`, creates: false };
}

/**
 * Reads an async message: `[Caller->] Target: text`.
 *
 * @param statement - The statement
 * @returns The ends and text, or null when the statement is not one
 */
function asyncOf(statement: string): { caller?: string; target: string; text: string } | null {
  const colon = indexOutside(statement, ':');
  if (colon <= 0) {
    return null;
  }
  const head = statement.slice(0, colon);
  const arrow = indexOutside(head, '->');
  const target = unquote(arrow < 0 ? head : head.slice(arrow + 2));
  const caller = arrow < 0 ? undefined : unquote(head.slice(0, arrow));
  if (!target || /\s/.test(target) || target.includes('.')) {
    return null;
  }
  return { caller, target, text: statement.slice(colon + 1).trim() };
}

/**
 * Reads a participant declaration: `[@Annotator] Name [as Label]`.
 *
 * @param statement - The statement
 * @returns The participant, or null when the statement is not one
 */
function participantOf(statement: string): { id: string; kind?: string; label?: string } | null {
  let rest = statement;
  let kind: string | undefined;
  if (rest.startsWith('@')) {
    const space = rest.search(/\s/);
    if (space < 0) {
      return null;
    }
    kind = rest.slice(1, space).toLowerCase();
    rest = rest.slice(space).trim();
  }
  const as = rest.search(/\sas\s/);
  const id = unquote(as < 0 ? rest : rest.slice(0, as));
  if (!id || (/\s/.test(id) && !rest.startsWith('"')) || /[(){}:=]/.test(id)) {
    return null;
  }
  const label = as < 0 ? undefined : unquote(rest.slice(as + 4));
  return { id, ...(kind ? { kind } : {}), ...(label ? { label } : {}) };
}

/**
 * Reads ZenUML text into participants and messages.
 *
 * @param source - The diagram's text, `zenuml` keyword included
 * @param say - Writes the adapter's words: what the starter is called, and
 *   what a participant is drawn as. In English unless given
 * @returns The diagram's title, participants and messages
 */
export function parseZenUml(source: string, say: Say = sayIn('en')): {
  title?: string;
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
} {
  const text = source.replace(/^\s*zenuml\b/, '');
  const tokens = tokenize(text);
  const participants: SequenceParticipant[] = [];
  const messages: SequenceMessage[] = [];
  const stack: Frame[] = [];
  let title: string | undefined;
  let replyNext = false;
  let starter = STARTER;
  let lastClosed: { label: string; opener: string } | null = null;

  const declare = (id: string, extra: Partial<SequenceParticipant> = {}): string => {
    const key = unquote(id);
    const existing = participants.find(one => String(one.id) === key);
    if (existing) {
      Object.assign(existing, extra);
    } else {
      participants.push({ id: key, ...extra });
    }
    return key;
  };
  const fragments = (): string[] =>
    stack.filter((frame): frame is Extract<Frame, { kind: 'fragment' }> => frame.kind === 'fragment')
      .map(frame => frame.label);
  const current = (): string => {
    for (let at = stack.length - 1; at >= 0; at--) {
      const frame = stack[at];
      if (frame.kind === 'call') {
        return frame.callee;
      }
    }
    return starter;
  };
  const push = (message: SequenceMessage): void => {
    const inside = fragments();
    messages.push(inside.length > 0 ? { ...message, fragments: inside } : message);
  };

  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at];
    if (token === '}') {
      const frame = stack.pop();
      lastClosed = frame?.kind === 'fragment' ? { label: frame.label, opener: frame.opener } : null;
      if (frame?.kind === 'call' && frame.reply) {
        push({ from: frame.callee, to: frame.caller, text: frame.reply, kind: 'reply' });
      }
      continue;
    }
    if (token === '{') {
      // A brace on a line of its own opens a block for nothing named.
      stack.push({ kind: 'group' });
      continue;
    }
    const opens = tokens[at + 1] === '{';
    if (opens) {
      at++;
    }
    const closed = lastClosed;
    lastClosed = null;

    const keyword = opens ? keywordOf(token) : null;
    if (keyword && SECTION_WORDS.includes(keyword.keyword)) {
      // Named with the fragment's opening label, condition and all -- `alt
      // available, else` -- so an else says what it is the alternative of,
      // and every section of an else-if chain names the same fragment.
      const opener = closed?.opener ?? 'alt';
      const condition = keyword.condition ? ` ${keyword.condition}` : '';
      stack.push({ kind: 'fragment', label: `${opener}, ${keyword.keyword}${condition}`, opener });
      continue;
    }
    if (keyword) {
      const condition = keyword.condition ? ` ${keyword.condition}` : '';
      const label = `${FRAGMENTS[keyword.keyword]}${condition}`;
      stack.push({ kind: 'fragment', label, opener: label });
      continue;
    }
    const lower = token.toLowerCase();
    if (opens && (lower === 'group' || lower.startsWith('group '))) {
      stack.push({ kind: 'group' });
      continue;
    }
    if (lower.startsWith('title ')) {
      title = plain(token.slice('title '.length));
      continue;
    }
    if (lower.startsWith('@starter(') && token.endsWith(')')) {
      starter = declare(token.slice('@starter('.length, -1));
      continue;
    }
    if (lower === '@return' || lower === '@reply') {
      replyNext = true;
      continue;
    }
    if (lower === 'return' || lower.startsWith('return ')) {
      const frame = [...stack].reverse().find((one): one is Extract<Frame, { kind: 'call' }> => one.kind === 'call');
      push({ from: current(), to: frame?.caller ?? starter, text: plain(unquote(token.slice('return'.length))), kind: 'reply' });
      continue;
    }

    const asyncMessage = token.startsWith('@') ? null : asyncOf(token);
    if (asyncMessage) {
      const from = asyncMessage.caller ? declare(asyncMessage.caller) : current();
      const to = declare(asyncMessage.target);
      push({ from, to, text: plain(unquote(asyncMessage.text)), kind: replyNext ? 'reply' : 'async' });
      replyNext = false;
      continue;
    }

    const call = token.startsWith('@') ? null : callOf(token);
    if (call) {
      const from = call.caller ? declare(call.caller) : current();
      const to = declare(call.target);
      push({ from, to, text: plain(call.text), kind: call.creates ? 'create' : 'sync' });
      if (opens) {
        stack.push({ kind: 'call', caller: from, callee: to, ...(call.assigned ? { reply: call.assigned } : {}) });
      } else if (call.assigned) {
        push({ from: to, to: from, text: call.assigned, kind: 'reply' });
      }
      replyNext = false;
      continue;
    }

    const participant = opens ? null : participantOf(token);
    if (participant) {
      declare(participant.id, {
        ...(participant.kind ? { kind: sayKnown(participant.kind, PARTICIPANT_KINDS, say) } : {}),
        ...(participant.label ? { label: participant.label } : {}),
      });
      continue;
    }
    if (opens) {
      stack.push({ kind: 'group' });
    }
  }

  // The starter is drawn only when a message comes from it.
  const starterUsed = messages.some(message => message.from === STARTER || message.to === STARTER);
  if (starterUsed) {
    participants.unshift({ id: STARTER, label: say('participant.starter') });
  }
  return { ...(title ? { title } : {}), participants, messages };
}

/**
 * How far down the page the plugin drew a message or a reply, from the
 * coordinates it wrote: its arrow's line, or, for a call or a reply to itself,
 * which draws no line, its label.
 *
 * Read from the attributes rather than measured, because a diagram in a
 * container that is not showing -- a tab not chosen yet -- measures nothing.
 *
 * @param group - The group the plugin drew for one message
 * @returns Its height on the page, or null when it carries none
 */
function drawnAt(group: Element): number | null {
  const anchor = Array.from(group.children).find(child => child.localName === 'line' || child.localName === 'text');
  if (!anchor) {
    return null;
  }
  const y = Number.parseFloat(anchor.getAttribute(anchor.localName === 'line' ? 'y1' : 'y') ?? '');
  return Number.isFinite(y) ? y : null;
}

/**
 * The number the plugin drew beside a message or a reply, in the message's
 * own group: `1.1` for the first call made inside the first one.
 *
 * @param group - The group the plugin drew for one message
 * @returns The number as drawn, or null when it drew none
 */
function numberDrawnIn(group: Element): string | null {
  const number = Array.from(group.children)
    .find(child => child.localName === 'text' && (child.classList.contains('seq-number') || child.classList.contains('zenuml-seq-num')));
  const text = number?.textContent?.trim() ?? '';
  return text === '' ? null : text;
}

/**
 * ZenUML diagrams, read from their text into a sequence layer.
 *
 * Each message is numbered as the plugin numbers it, by the number drawn in
 * the group it is paired with. The number says which call a message is made
 * inside, which the text read leaves unsaid.
 *
 * @param context - The diagram
 * @returns The conversion
 */
export function zenuml(context: DiagramContext): DiagramConversion {
  const { title, participants, messages } = parseZenUml(context.text ?? '', context.say);
  if (messages.length === 0 && participants.length === 0) {
    return { layers: [] };
  }
  // The plugin draws each message and each reply as a group, but in passes
  // by kind -- every call, then the calls to self, the creations and the
  // replies -- and an assigned call's reply ahead of the replies inside it.
  // Each is drawn at the height its moment has, so the groups are put back
  // in time order by that. A group with no height to read would have to be
  // paired blindly, and an outline on the wrong message misleads more than
  // none does, so the highlight is withdrawn instead.
  const placed = all(context.svg, 'g.message, g.return, g.creation, g.zenuml-message').map(group => ({ group, y: drawnAt(group) }));
  const drawn = placed.every(one => one.y !== null)
    ? placed.sort((a, b) => (a.y ?? 0) - (b.y ?? 0)).map(one => one.group)
    : [];
  const paired = drawn.length === messages.length;
  const selectors = paired ? selectorsFor(drawn) : undefined;
  const numbered = paired
    ? messages.map((message, at) => {
        const number = numberDrawnIn(drawn[at]);
        return number === null ? message : { ...message, number };
      })
    : messages;
  const layer: MaidrLayer = {
    id: context.layerId('sequence'),
    type: TraceType.SEQUENCE,
    ...(selectors ? { selectors } : {}),
    data: { participants, messages: numbered },
  };
  return { layers: [layer], ...(title ? { title } : {}) };
}
