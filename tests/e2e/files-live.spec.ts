import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Download, FileChooser, FrameLocator, Page } from '@playwright/test';
import { expect, expectReachable, openSettings, test } from './fixtures';
import { fakeNetwork, generalRelays, installSignerExtension, signApplet } from './live-network';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
/** Where the proofs for the pull request are written. */
const PROOFS = 'test-results/files-proofs';

/**
 * The live shell's `fs` domain (D-090). An applet asks for a file, files, a folder or a place to
 * save and gets the browser's own picker, with nothing switched on; what the person picks is read
 * and written in place under `/picked`. Shared files are an extra switched on in Settings: a
 * `/files` root kept in this browser, which the picker then offers beside the device. Each step
 * leaves a screenshot of what it proved.
 */
const FILE_MANAGER = `<!doctype html><html><head><meta charset="utf-8"><title>Files</title>
<style>body{font:14px system-ui;margin:12px}button{margin:2px}#list,#out{font-family:monospace;white-space:pre}</style></head><body>
<h1>File manager</h1>
<p><button id="info">Roots</button><button id="note">New note</button><button id="refresh">List</button>
<button id="open">Open…</button><button id="save">Save as…</button><button id="pieces">Save in pieces…</button><button id="overwrite">Overwrite opened</button><button id="remove">Delete note</button><button id="folder">Folder…</button><button id="many">Several…</button><button id="big">Write a mebibyte</button><button id="burst">List at once</button></p>
<p id="out">ready</p><p id="list"></p><script>
const fs = window.napplet.fs;
const out = (text) => { document.getElementById('out').textContent = text; };
const fail = (error) => out('refused: ' + (error && (error.code || error.message || error)));
const b64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const text = (data) => new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
let opened = '';
async function walk(path, depth) {
  const lines = [];
  for (const entry of (await fs.list(path)).sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push('  '.repeat(depth) + (entry.kind === 'directory' ? entry.name + '/' : entry.name + ' (' + entry.size + ' B)'));
    if (entry.kind === 'directory') lines.push(...await walk(entry.path, depth + 1));
  }
  return lines;
}
async function show(path) { document.getElementById('list').textContent = (await walk(path, 0)).join('\\n') || '(empty)'; }
const refresh = () => show('/files');
document.getElementById('info').onclick = () => fs.info().then((info) => out(info.roots.map((root) => root.path + ' ' + root.name + ': ' + root.permissions.join(',')).join('\\n')), fail);
document.getElementById('note').onclick = async () => {
  try {
    await fs.mkdir('/files/notes', { recursive: true });
    const result = await fs.write('/files/notes/hello.txt', b64('Hello from the file manager'));
    out('saved ' + result.bytesWritten + ' bytes'); await refresh();
  } catch (error) { fail(error); }
};
document.getElementById('refresh').onclick = () => refresh().then(() => out('listed'), fail);
document.getElementById('open').onclick = async () => {
  try {
    const picked = await fs.pickFile({ accept: [{ extension: '.txt' }], description: 'A note to read' });
    opened = picked.entries[0].path;
    const read = await fs.read(opened);
    out('opened ' + opened + ' [' + picked.entries[0].permissions.join(',') + ']: ' + text(read.data));
  } catch (error) { fail(error); }
};
document.getElementById('overwrite').onclick = () => fs.write(opened, b64('mine now')).then(() => out('overwrote ' + opened), fail);
document.getElementById('save').onclick = async () => {
  try {
    const picked = await fs.pickSaveFile({ suggestedName: 'copy.txt' });
    await fs.write(picked.entries[0].path, b64('A copy'));
    out('saved to ' + picked.entries[0].path);
  } catch (error) { fail(error); }
};
document.getElementById('pieces').onclick = async () => {
  try {
    const picked = await fs.pickSaveFile({ suggestedName: 'pieces.txt' });
    const path = picked.entries[0].path;
    await fs.write(path, b64('one,'));
    await fs.write(path, b64('two,'), { mode: 'append' });
    await fs.write(path, b64('three'), { mode: 'append' });
    out('saved 3 pieces to ' + path);
  } catch (error) { fail(error); }
};
document.getElementById('folder').onclick = async () => {
  try {
    const picked = await fs.pickDirectory();
    await show(picked.entries[0].path);
    out('folder ' + picked.entries[0].path + ' [' + picked.entries[0].permissions.join(',') + ']');
  } catch (error) { fail(error); }
};
document.getElementById('many').onclick = () => fs.pickFiles().then((picked) => out('picked ' + picked.entries.map((entry) => entry.path).join(' ')), fail);
document.getElementById('big').onclick = async () => {
  try {
    const bytes = new Uint8Array(1 << 20).fill(65);
    let binary = ''; for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
    const result = await fs.write('/files/big.bin', btoa(binary));
    out('wrote ' + result.bytesWritten + ' bytes');
  } catch (error) { fail(error); }
};
document.getElementById('burst').onclick = async () => {
  try {
    const { limits } = await fs.info();
    const all = await Promise.all(Array.from({ length: limits.maxInFlightRequests }, () => fs.list('/files')));
    out('listed ' + all.length + ' times at once');
  } catch (error) { fail(error); }
};
document.getElementById('remove').onclick = () => fs.remove('/files/notes/hello.txt').then(() => { out('deleted'); return refresh(); }, fail);
</script></body></html>`;

async function proof(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${PROOFS}/${name}.png` });
}

async function signIn(page: Page): Promise<ReturnType<typeof signApplet>> {
  const applet = signApplet({ servers: ['https://blobs.test'], requires: ['fs'], optional: [], html: FILE_MANAGER });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
  await installSignerExtension(page);
  await page.goto(`${base}/app/`);
  await page.getByRole('button', { name: /^Browser extension/ }).click();
  return applet;
}

async function runApplet(page: Page, applet: ReturnType<typeof signApplet>, shot?: string): Promise<FrameLocator> {
  await page.getByRole('button', { name: 'Open an applet' }).click();
  await page.getByRole('searchbox', { name: 'Find an applet' }).fill(applet.address(['wss://catalogue.test']));
  await page.getByRole('button', { name: 'Look up' }).click();
  const dialog = page.getByRole('region', { name: 'Applets window' });
  await expect(dialog.getByRole('heading', { name: 'Feed applet' })).toBeVisible();
  if (shot) await proof(page, shot);
  await dialog.getByRole('button', { name: 'Run' }).click();
  const frame = page.frameLocator('iframe[data-window-id]').last();
  await expect(frame.locator('h1')).toHaveText('File manager', { timeout: 20_000 });
  return frame;
}

async function switchFiles(page: Page, on: boolean, shot?: string): Promise<void> {
  const settings = await openSettings(page, 'Files');
  const box = settings.getByRole('checkbox', { name: SWITCH });
  await (on ? box.check() : box.uncheck());
  if (shot) await proof(page, shot);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
}

const SWITCH = 'Keep shared files in this browser';
const deviceFile = (name: string, body: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });

/** Click something in the applet and catch the browser's own file picker, which must open from that click alone. */
async function browserPicker(page: Page, click: () => Promise<void>): Promise<FileChooser> {
  const chooser = page.waitForEvent('filechooser', { timeout: 10_000 });
  await click();
  return chooser;
}

/**
 * Playwright cannot drive the browser's save picker, so the page gets one that answers with a real
 * file handle, in the origin-private file system, under the name the picker was asked to suggest.
 */
async function stubSavePicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker: (options?: { suggestedName?: string }) => Promise<FileSystemFileHandle> }).showSaveFilePicker = async (options) => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('picked-on-device', { create: true });
      return folder.getFileHandle(options?.suggestedName ?? 'untitled', { create: true });
    };
  });
}

const onDevice = (page: Page, name: string): Promise<string> => page.evaluate(async (file) => {
  const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('picked-on-device');
  return (await (await folder.getFileHandle(file)).getFile()).text();
}, name);

test('with nothing switched on, an applet opens and saves through the browser\'s own pickers', async ({ page }, testInfo) => {
  await stubSavePicker(page);
  const applet = await signIn(page);
  const settings = await openSettings(page, 'Files');
  await expect(settings.getByRole('checkbox', { name: SWITCH })).not.toBeChecked();
  await proof(page, '01-settings-shared-files-off');
  await page.keyboard.press('Escape');

  const frame = await runApplet(page, applet, '02-applet-review-asks-for-your-files');
  await frame.locator('#info').click();
  await expect(frame.locator('#out')).toHaveText('/picked Picked: read,list');

  // One click in the applet opens the browser's picker; the shell's dialog waits behind it.
  const one = await browserPicker(page, () => frame.locator('#open').click());
  expect(one.isMultiple()).toBe(false);
  const dialog = page.getByRole('dialog', { name: 'Choose a file' });
  await expect(dialog).toContainText('A note to read');
  await expect(dialog.getByRole('group')).toHaveCount(0);
  await proof(page, '03-device-picker-choose-a-file');
  await one.setFiles(deviceFile('from-device.txt', 'Brought in from the device'));
  await expect(frame.locator('#out')).toHaveText('opened /picked/from-device.txt [read]: Brought in from the device');
  await expect(dialog).toHaveCount(0);
  await frame.locator('#overwrite').click();
  await expect(frame.locator('#out')).toHaveText('refused: permission-denied');

  const many = await browserPicker(page, () => frame.locator('#many').click());
  expect(many.isMultiple()).toBe(true);
  await many.setFiles([deviceFile('a.txt', 'a'), deviceFile('from-device.txt', 'again')]);
  await expect(frame.locator('#out')).toHaveText('picked /picked/a.txt /picked/from-device (2).txt');

  const album = testInfo.outputPath('album');
  await mkdir(join(album, 'trip'), { recursive: true });
  await writeFile(join(album, 'cover.txt'), 'cover');
  await writeFile(join(album, 'trip', 'day-1.txt'), 'day one');
  const folder = await browserPicker(page, () => frame.locator('#folder').click());
  await folder.setFiles(album);
  await expect(frame.locator('#out')).toHaveText('folder /picked/album [read,list]');
  await expect(frame.locator('#list')).toHaveText('cover.txt (5 B)\ntrip/\n  day-1.txt (7 B)');
  await proof(page, '04-applet-lists-a-picked-folder');

  await frame.locator('#save').click();
  await expect(frame.locator('#out')).toHaveText('saved to /picked/copy.txt');
  expect(await onDevice(page, 'copy.txt')).toBe('A copy');
  await frame.locator('#pieces').click();
  await expect(frame.locator('#out')).toHaveText('saved 3 pieces to /picked/pieces.txt');
  expect(await onDevice(page, 'pieces.txt')).toBe('one,two,three');

  // Closing the shell's dialog tells the applet nothing was picked.
  await browserPicker(page, () => frame.locator('#open').click());
  await page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(frame.locator('#out')).toHaveText('refused: cancelled');

  // No shared files: there is no /files to list.
  await frame.locator('#refresh').click();
  await expect(frame.locator('#out')).toHaveText('refused: not-found');
});

test('a browser with no save picker: the person names the file, then saves it once and whole', async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const applet = await signIn(page);
  const frame = await runApplet(page, applet);
  const downloads: Download[] = [];
  page.on('download', (download) => downloads.push(download));

  await frame.locator('#pieces').click();
  const save = page.getByRole('dialog', { name: 'Save a file' });
  await expect(save.getByRole('textbox', { name: 'Name' })).toHaveValue('pieces.txt');
  await proof(page, '05-device-save-name-the-file');
  await save.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(frame.locator('#out')).toHaveText('saved 3 pieces to /picked/pieces.txt');

  // Nothing downloads on its own: the file waits, whole, for the person to save it.
  const ready = page.getByRole('complementary', { name: 'Ready to save' }).locator('li[data-ready-save="pieces.txt"]');
  await expect(ready).toContainText('13 B');
  expect(downloads).toHaveLength(0);
  await expectReachable(page, 'a file ready to save');
  await proof(page, '06-device-save-ready-to-save');
  const download = page.waitForEvent('download');
  await ready.getByRole('button', { name: 'Save pieces.txt' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe('pieces.txt');
  expect(await readFile(await saved.path(), 'utf8')).toBe('one,two,three');
  await expect(ready).toHaveCount(0);
  expect(downloads).toHaveLength(1);

  // Written again, it is offered again; put aside, it goes without a download.
  await frame.locator('#pieces').click();
  await page.getByRole('dialog', { name: 'Save a file' }).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(frame.locator('#out')).toHaveText('saved 3 pieces to /picked/pieces (2).txt');
  await ready.getByRole('button', { name: 'Discard pieces.txt' }).click();
  await expect(ready).toHaveCount(0);
  expect(downloads).toHaveLength(1);

  // A file still waiting when the person signs out does not wait for whoever signs in next.
  await frame.locator('#pieces').click();
  await page.getByRole('dialog', { name: 'Save a file' }).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(ready).toHaveCount(1);
  await page.locator('details.account summary').click();
  await page.locator('details.account').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: /^Browser extension/ })).toBeVisible();
  await expect(ready).toHaveCount(0);
});

test('where the applet\'s click does not count in the shell, the dialog\'s own button opens the browser\'s picker', async ({ page }) => {
  // A browser that does not pass the applet's click up to the page that holds it.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userActivation', { get: () => ({ isActive: false, hasBeenActive: false }) });
  });
  await stubSavePicker(page);
  const applet = await signIn(page);
  const frame = await runApplet(page, applet);
  let choosers = 0;
  page.on('filechooser', () => (choosers += 1));
  await frame.locator('#open').click();
  const dialog = page.getByRole('dialog', { name: 'Choose a file' });
  await expect(dialog.getByRole('button', { name: 'Browse…' })).toBeVisible();
  expect(choosers).toBe(0);
  await proof(page, '19-device-picker-waits-for-browse');
  const chooser = await browserPicker(page, () => dialog.getByRole('button', { name: 'Browse…' }).click());
  await chooser.setFiles(deviceFile('from-device.txt', 'Brought in from the device'));
  await expect(frame.locator('#out')).toHaveText('opened /picked/from-device.txt [read]: Brought in from the device');

  await frame.locator('#save').click();
  await page.getByRole('dialog', { name: 'Save a file' }).getByRole('button', { name: 'Save…' }).click();
  await expect(frame.locator('#out')).toHaveText('saved to /picked/copy.txt');
  expect(await onDevice(page, 'copy.txt')).toBe('A copy');
});

test('shared files switched on in Settings are there at once, and the picker asks which place', async ({ page }) => {
  await stubSavePicker(page);
  const applet = await signIn(page);
  const frame = await runApplet(page, applet);
  await switchFiles(page, true, '07-settings-shared-files-on');
  await frame.locator('#info').click();
  await expect(frame.locator('#out')).toHaveText('/picked Picked: read,list\n/files Files: read,list,write,create,delete,watch');
  await frame.locator('#note').click();
  await expect(frame.locator('#out')).toHaveText('saved 27 bytes');
  await expect(frame.locator('#list')).toHaveText('notes/\n  hello.txt (27 B)');
  await proof(page, '08-applet-saved-to-shared-files');

  await frame.locator('#open').click();
  const picker = page.getByRole('dialog', { name: 'Choose a file' });
  const places = picker.getByRole('group', { name: 'Choose from' });
  await expect(places.getByRole('button')).toHaveText(['This device', 'Shared files']);
  await proof(page, '09-picker-asks-which-place');
  await places.getByRole('button', { name: 'Shared files' }).click();
  await picker.getByRole('button', { name: /^notes/ }).click();
  await picker.getByRole('button', { name: /^hello\.txt/ }).click();
  await proof(page, '10-shared-files-choose-a-file');
  await picker.getByRole('button', { name: 'Choose' }).click();
  await expect(frame.locator('#out')).toHaveText('opened /files/notes/hello.txt [read,list,write,create,delete,watch]: Hello from the file manager');

  await frame.locator('#open').click();
  const device = await browserPicker(page, () => page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'This device' }).click());
  await device.setFiles(deviceFile('from-device.txt', 'Brought in from the device'));
  await expect(frame.locator('#out')).toHaveText('opened /picked/from-device.txt [read]: Brought in from the device');

  await frame.locator('#open').click();
  await page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'Shared files' }).click();
  await page.getByRole('dialog', { name: 'Choose a file' }).locator('input[type=file]').setInputFiles(deviceFile('added.txt', 'Added to the shared files'));
  await expect(page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: /^added\.txt/ })).toHaveAttribute('aria-pressed', 'true');
  await proof(page, '11-shared-files-added-from-device');
  await page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'Choose' }).click();
  await expect(frame.locator('#out')).toHaveText('opened /files/added.txt [read,list,write,create,delete,watch]: Added to the shared files');

  await frame.locator('#save').click();
  const save = page.getByRole('dialog', { name: 'Save a file' });
  await expect(save.getByRole('group', { name: 'Save to' })).toBeVisible();
  await save.getByRole('button', { name: 'Shared files' }).click();
  await expect(save.getByRole('textbox', { name: 'Name' })).toHaveValue('copy.txt');
  await save.getByRole('button', { name: /^notes/ }).click();
  await proof(page, '12-shared-files-save-a-file');
  await save.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(frame.locator('#out')).toHaveText('saved to /files/notes/copy.txt');

  await frame.locator('#save').click();
  await page.getByRole('dialog', { name: 'Save a file' }).getByRole('button', { name: 'This device' }).click();
  await expect(frame.locator('#out')).toHaveText('saved to /picked/copy.txt');
  expect(await onDevice(page, 'copy.txt')).toBe('A copy');

  await frame.locator('#folder').click();
  const folder = page.getByRole('dialog', { name: 'Choose a folder' });
  await folder.getByRole('button', { name: 'Shared files' }).click();
  await folder.getByRole('button', { name: /^notes/ }).click();
  await proof(page, '13-shared-files-choose-a-folder');
  await folder.getByRole('button', { name: 'Use this folder' }).click();
  await expect(frame.locator('#out')).toHaveText('folder /files/notes [read,list,write,create,delete,watch]');

  await frame.locator('#many').click();
  const many = page.getByRole('dialog', { name: 'Choose files' });
  await many.getByRole('button', { name: 'Shared files' }).click();
  await many.getByRole('button', { name: /^added\.txt/ }).click();
  await many.getByRole('button', { name: /^notes/ }).click();
  await many.getByRole('button', { name: /^hello\.txt/ }).click();
  await many.getByRole('button', { name: /^copy\.txt/ }).click();
  await proof(page, '14-shared-files-choose-files');
  await many.getByRole('button', { name: 'Back' }).click();
  await expect(many.getByRole('group', { name: 'Choose from' })).toBeVisible();
  await many.getByRole('button', { name: 'Shared files' }).click();
  await many.getByRole('button', { name: /^added\.txt/ }).click();
  await many.getByRole('button', { name: 'Choose' }).click();
  await expect(frame.locator('#out')).toHaveText('picked /files/added.txt');

  await frame.locator('#open').click();
  await page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(frame.locator('#out')).toHaveText('refused: cancelled');

  // Switched off, the shared files are gone at once; the device is still a click away.
  await switchFiles(page, false, '15-settings-shared-files-switched-off');
  await frame.locator('#refresh').click();
  await expect(frame.locator('#out')).toHaveText('refused: not-found');
  await proof(page, '16-applet-finds-no-shared-files');
  const again = await browserPicker(page, () => frame.locator('#open').click());
  await again.setFiles(deviceFile('still.txt', 'Still here'));
  await expect(frame.locator('#out')).toHaveText('opened /picked/still.txt [read]: Still here');
});

test('the shared files outlive a reload, kept in this browser', async ({ page }) => {
  const applet = await signIn(page);
  await switchFiles(page, true);
  let frame = await runApplet(page, applet);
  await frame.locator('#note').click();
  await expect(frame.locator('#out')).toHaveText('saved 27 bytes');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible({ timeout: 20_000 });
  frame = await runApplet(page, applet);
  await frame.locator('#refresh').click();
  await expect(frame.locator('#list')).toHaveText('notes/\n  hello.txt (27 B)');
  // The largest write the files advertise, and as many listings at once as they advertise, all get through the guard.
  await frame.locator('#big').click();
  await expect(frame.locator('#out')).toHaveText('wrote 1048576 bytes', { timeout: 15_000 });
  await frame.locator('#burst').click();
  await expect(frame.locator('#out')).toHaveText('listed 8 times at once', { timeout: 15_000 });
});

test('the preview has no files, and says so in Settings', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const settings = await openSettings(page, 'Files');
  await expect(settings.getByRole('tabpanel', { name: 'Files' })).toContainText('The preview has no files.');
  await expect(settings.getByRole('checkbox')).toHaveCount(0);
  await proof(page, '17-settings-files-preview');
});

test('a browser that cannot keep shared files says so, and its pickers still work', async ({ page }) => {
  // Older Safari: the origin-private file system without a page-side writer.
  await page.addInitScript(() => {
    delete (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable;
  });
  const applet = await signIn(page);
  const settings = await openSettings(page, 'Files');
  await expect(settings.getByRole('tabpanel', { name: 'Files' })).toContainText('This browser cannot keep shared files.');
  await expect(settings.getByRole('checkbox')).toHaveCount(0);
  await proof(page, '18-settings-files-no-shared-files');
  await page.keyboard.press('Escape');
  const frame = await runApplet(page, applet);
  const chooser = await browserPicker(page, () => frame.locator('#open').click());
  await chooser.setFiles(deviceFile('from-device.txt', 'Brought in from the device'));
  await expect(frame.locator('#out')).toHaveText('opened /picked/from-device.txt [read]: Brought in from the device');
});
