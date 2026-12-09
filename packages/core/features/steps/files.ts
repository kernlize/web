import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import type { Ask, FilePickAnswer } from '@kernlize/core';
import { createBufferedFile, createMemoryFolder, FILES_SETTING_KEY, readOnlyFile, type DirectoryHandleLike, type FileHandleLike, type KernlFiles } from '@kernlize/modules/fs';
import { blobFetcher, boot, k, settle } from './kernl.js';
import { scratch, type CoreWorld } from './world.js';

interface FilesScratch {
  folder: DirectoryHandleLike;
  asked: string[];
  /** What the person saved to their device, by name. */
  saved: Map<string, FileHandleLike>;
}

const b64 = (value: string): string => Buffer.from(value, 'utf8').toString('base64');
const fromB64 = (value: string): string => Buffer.from(value, 'base64').toString('utf8');

function files(world: CoreWorld): FilesScratch {
  const value = (scratch(world).files as FilesScratch | undefined) ?? { folder: createMemoryFolder(), asked: [], saved: new Map() };
  scratch(world).files = value;
  return value;
}

function api(world: CoreWorld): KernlFiles {
  return k(world).kernl.fs;
}

/** The last result of a type the applet received, waiting a little for it to arrive. */
async function resultOf(world: CoreWorld, type: string): Promise<Record<string, unknown>> {
  for (let waited = 0; waited < 40; waited += 1) {
    const found = [...k(world).received].reverse().find((entry) => entry.type === type);
    if (found) return found;
    await settle();
  }
  throw new Error(`no ${type} arrived`);
}

let requestCount = 0;
async function ask(world: CoreWorld, message: Record<string, unknown>): Promise<void> {
  requestCount += 1;
  k(world).channel?.port1.postMessage({ id: `fs-${requestCount}`, ...message });
  await settle();
}

type Pick = (ask: Ask<'fs.pick'>) => FilePickAnswer | undefined;

function bootWithFiles(world: CoreWorld, pick?: Pick, supported = true): void {
  const { folder, asked } = files(world);
  const asks = pick ? { asks: { 'fs.pick': (question: Ask<'fs.pick'>) => {
    asked.push(question.defaultText.title);
    return pick(question);
  } } } : {};
  boot(world, { filesystem: supported ? { directory: async () => folder } : { supported: false } }, { ...blobFetcher(world), ...asks });
}

/** A file on the person's device, as the browser's picker hands it over. */
function deviceFile(text: string) {
  const bytes = new TextEncoder().encode(text);
  return { size: bytes.length, lastModified: 1, slice: (start?: number, end?: number) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer as ArrayBuffer }) };
}

/** The person picks a file from their device: the shell shows it to the window that asked, as a host's picker does. */
const fromDevice = (world: CoreWorld, name: string): Pick => (ask) => ({ paths: api(world).mount(ask.windowId!, ask.facts.mode, [readOnlyFile(name, deviceFile('# Report'))]) });

Given('the person switched shared files on', (world: CoreWorld) => {
  scratch(world).storage.setItem(FILES_SETTING_KEY, 'on');
});

Given('a kernl shell over that host and pool whose files live in memory', (world: CoreWorld) => {
  bootWithFiles(world);
});

Given('a kernl shell whose files live in memory, where the person picks {string}', (world: CoreWorld, path: string) => {
  bootWithFiles(world, () => ({ paths: [path] }));
});

Given('a kernl shell whose files live in memory, where the person picks {string} from their device', (world: CoreWorld, name: string) => {
  bootWithFiles(world, fromDevice(world, name));
});

Given('a kernl shell in a browser that cannot keep shared files, where the person picks {string} from their device', (world: CoreWorld, name: string) => {
  bootWithFiles(world, fromDevice(world, name), false);
});

Given('a kernl shell whose files live in memory, where the person saves to {string} on their device', (world: CoreWorld, name: string) => {
  bootWithFiles(world, (ask) => {
    const file = createBufferedFile(name, 1 << 20, () => undefined);
    files(world).saved.set(name, file);
    return { paths: api(world).mount(ask.windowId!, ask.facts.mode, [file]) };
  });
});

Given('a kernl shell whose files live in memory, where the person cancels every picker', (world: CoreWorld) => {
  bootWithFiles(world, () => undefined);
});

Given("the shell's files hold {string}", async (world: CoreWorld, path: string) => {
  const segments = path.split('/').slice(2);
  const name = segments.pop()!;
  await api(world).importFile(`/files${segments.length ? `/${segments.join('/')}` : ''}`, name, new TextEncoder().encode('# Report'));
});

When('the person switches shared files {word}', (world: CoreWorld, state: string) => {
  api(world).setEnabled(state === 'on');
});

When("the applet asks for the files' roots", async (world: CoreWorld) => {
  await ask(world, { type: 'fs.info' });
});

When('the applet writes {string} to {string}', async (world: CoreWorld, value: string, path: string) => {
  await ask(world, { type: 'fs.write', path, data: b64(value) });
  await resultOf(world, 'fs.write.result');
});

When('the applet reads {string}', async (world: CoreWorld, path: string) => {
  await ask(world, { type: 'fs.read', path });
});

When('the applet watches {string}', async (world: CoreWorld, path: string) => {
  await ask(world, { type: 'fs.watch', path });
  expect((await resultOf(world, 'fs.watch.result')).watchId).toEqual(expect.any(String));
});

When('the applet asks the person to pick a file', async (world: CoreWorld) => {
  await ask(world, { type: 'fs.pickFile', options: { accept: [{ extension: '.md' }] } });
});

When('the applet asks the person where to save', async (world: CoreWorld) => {
  await ask(world, { type: 'fs.pickSaveFile', options: { suggestedName: 'export.csv' } });
});

Then('the shell says shared files are off', (world: CoreWorld) => {
  expect(api(world).enabled()).toBe(false);
  expect(api(world).supported).toBe(true);
});

Then('the shell says this browser cannot keep shared files', (world: CoreWorld) => {
  expect(api(world).supported).toBe(false);
});

Then('the applet is told of the roots {string}', async (world: CoreWorld, paths: string) => {
  const info = (await resultOf(world, 'fs.info.result')).info as { roots: Array<{ path: string }> };
  expect(info.roots.map((root) => root.path)).toEqual(paths.split(', '));
});

Then("the applet's write committed {int} bytes", async (world: CoreWorld, bytes: number) => {
  expect((await resultOf(world, 'fs.write.result')).result).toEqual({ bytesWritten: bytes, size: bytes });
});

Then("the applet's write is refused with {string}", async (world: CoreWorld, reason: string) => {
  expect((await resultOf(world, 'fs.write.result')).error).toBe(reason);
});

Then("the person's device holds {string} in {string}", async (world: CoreWorld, value: string, name: string) => {
  const file = await files(world).saved.get(name)!.getFile();
  expect(new TextDecoder().decode(await file.slice().arrayBuffer())).toBe(value);
});

Then('the applet reads back {string}', async (world: CoreWorld, value: string) => {
  const result = (await resultOf(world, 'fs.read.result')).result as { data: string; eof: boolean };
  expect(fromB64(result.data)).toBe(value);
  expect(result.eof).toBe(true);
});

Then("the applet's listing of {string} names {string}", async (world: CoreWorld, path: string, name: string) => {
  await ask(world, { type: 'fs.list', path });
  const entries = (await resultOf(world, 'fs.list.result')).entries as Array<{ name: string }>;
  expect(entries.map((entry) => entry.name)).toContain(name);
});

Then("the shell's own listing of {string} names {string}", async (world: CoreWorld, path: string, name: string) => {
  expect((await api(world).list(path)).map((entry) => entry.name)).toContain(name);
});

Then('the applet hears that {string} was created', async (world: CoreWorld, path: string) => {
  expect((await resultOf(world, 'fs.changed')).change).toEqual(expect.objectContaining({ path, kind: 'created' }));
});

Then("the applet's read is refused with {string}", async (world: CoreWorld, reason: string) => {
  const result = await resultOf(world, 'fs.read.result');
  expect(result.error).toBe(reason);
  expect(result).not.toHaveProperty('result');
});

Then('the person was asked to {string}', (world: CoreWorld, title: string) => {
  expect(files(world).asked).toEqual([title]);
});

Then('the applet was handed {string}', async (world: CoreWorld, path: string) => {
  const result = (await resultOf(world, 'fs.pickFile.result')).result as { entries: Array<{ path: string; kind: string }> };
  expect(result.entries).toEqual([expect.objectContaining({ path, kind: 'file' })]);
});

Then('the applet was handed {string} to save to', async (world: CoreWorld, path: string) => {
  const result = (await resultOf(world, 'fs.pickSaveFile.result')).result as { entries: Array<{ path: string; permissions: string[] }> };
  expect(result.entries).toEqual([expect.objectContaining({ path, kind: 'file', permissions: ['read', 'write', 'create'] })]);
});

Then("the applet's picker is refused with {string}", async (world: CoreWorld, reason: string) => {
  expect((await resultOf(world, 'fs.pickFile.result')).error).toBe(reason);
});
