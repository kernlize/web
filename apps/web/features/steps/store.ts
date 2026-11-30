import { expect } from 'vitest';
import { Given, Then } from 'quickpickle';
import { explainOpenFailure } from '../../src/shell/launcher-reasons.ts';
import { acceptsWords, authorsOf, nip05Words, looksLikeAddress, missingDomains, rememberWords, requestWords, roleWords, toggleTopic, topicBubbles, versionWords } from '../../src/shell/store.ts';

const list = (text: string): string[] => (text === '' ? [] : text.split(',').map((part) => part.trim()));

Then('{string} is an applet address', (_world: unknown, text: string) => {
  expect(looksLikeAddress(text)).toBe(true);
});

Then('{string} is not an applet address', (_world: unknown, text: string) => {
  expect(looksLikeAddress(text)).toBe(false);
});

Then('the topic bubbles for popular {string} with {string} selected are {string}', (_world: unknown, popular: string, selected: string, expected: string) => {
  const counts = list(popular).map((entry) => {
    const [topic = '', count = '0'] = entry.split(':');
    return { topic, count: Number(count) };
  });
  const bubbles = topicBubbles(counts, list(selected)).map(({ topic, count, on }) => `${topic}:${count}:${on ? 'on' : 'off'}`);
  expect(bubbles).toEqual(list(expected));
});

Then('toggling {string} into {string} selects {string}', (_world: unknown, topic: string, selected: string, expected: string) => {
  expect(toggleTopic(list(selected), topic)).toEqual(list(expected));
});

Then('toggling {string} out of {string} selects {string}', (_world: unknown, topic: string, selected: string, expected: string) => {
  expect(toggleTopic(list(selected), topic)).toEqual(list(expected));
});

Then('an applet requiring {string} on a shell offering {string} needs {string}', (_world: unknown, requires: string, offered: string, expected: string) => {
  expect(missingDomains({ requires: list(requires) }, list(offered))).toEqual(list(expected));
});

interface Request {
  source: string;
  action: string;
  archetype: string;
}

const lastRequest: { value?: Request } = {};

Then('the request from {string} to {string} a {string} reads {string}', (_world: unknown, source: string, action: string, archetype: string, words: string) => {
  lastRequest.value = { source, action, archetype };
  expect(requestWords(lastRequest.value)).toBe(words);
});

Then('the person asking the shell to {string} a {string} reads {string}', (_world: unknown, action: string, archetype: string, words: string) => {
  expect(requestWords({ action, archetype })).toBe(words);
});

Then('remembering it reads {string}', (_world: unknown, words: string) => {
  expect(rememberWords(lastRequest.value as Request)).toBe(words);
});

Then('the role {string} reads {string}', (_world: unknown, archetype: string, words: string) => {
  expect(roleWords(archetype)).toBe(words);
});

Then('accepting {string} reads {string}', (_world: unknown, conventions: string, words: string) => {
  expect(acceptsWords(list(conventions))).toBe(words);
});

Then(/^a (latest|pinned) version from commit "(.*)" reads "(.*)"$/, (_world: unknown, which: string, commit: string, words: string) => {
  expect(versionWords({ latest: which === 'latest', ...(commit ? { sourceCommit: commit } : {}) })).toBe(words);
});

function explainWithWarnings(reason: string): { words: string; warnings: unknown[] } {
  const warnings: unknown[] = [];
  const words = explainOpenFailure(new Error(reason), (_message, cause) => void warnings.push(cause));
  return { words, warnings };
}

Then('opening fails with {string} and the store says {string} without a warning', (_world: unknown, reason: string, words: string) => {
  expect(explainWithWarnings(reason)).toEqual({ words, warnings: [] });
});

Then('opening fails with {string} and the store says {string} with a warning', (_world: unknown, reason: string, words: string) => {
  const result = explainWithWarnings(reason);
  expect(result.words).toBe(words);
  expect(result.warnings.map((cause) => (cause as Error).message)).toEqual([reason]);
});

let listed: Array<{ publisher: string; address: string; publishedAt: number }> = [];

Given('listed applets by {string}', (_world: unknown, list: string) => {
  // `kernl` stands for an applet that comes with the shell.
  listed = list.split(',').map((item) => {
    const [who = '', at = '0'] = item.split(':');
    return { publisher: who, address: who === 'kernl' ? 'kernl:messages' : `naddr-of-${who}`, publishedAt: Number(at) };
  });
});

Then('the authors read {string} sorted as {string}', (_world: unknown, rows: string, order: string) => {
  const authors = authorsOf(listed);
  expect(authors.map((author) => author.pubkey)).toEqual(order.split(','));
  const expected = rows.split(',').map((row) => {
    const [pubkey = '', applets = '', , latest = ''] = row.split(' ');
    return { pubkey, applets: Number(applets), latest: Number(latest) };
  });
  expect([...authors].sort((a, b) => a.pubkey.localeCompare(b.pubkey))).toEqual(expected);
});

Then('an address that is {string} reads {string}', (_world: unknown, status: 'valid' | 'invalid' | 'unreachable' | 'checking', words: string) => {
  expect(nip05Words(status)).toBe(words);
});
