import type { FrameLocator, Page } from '@playwright/test';
import { expect, openSettings, test } from './fixtures';
import { fakeNetwork, generalRelays, installSignerExtension, signApplet } from './live-network';

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
/** Where the proofs for the pull request are written. */
const PROOFS = 'test-results/files-proofs';

/**
 * The live shell keeps files for applets in this browser's origin-private file system once the
 * person switches it on (D-090). A small file manager saves, lists, opens through the shell's
 * picker, saves through it, and is refused the moment the person switches the files off. Each step
 * leaves a screenshot of what it proved.
 */
const FILE_MANAGER = `<!doctype html><html><head><meta charset="utf-8"><title>Files</title>
<style>body{font:14px system-ui;margin:12px}button{margin:2px}#list,#out{font-family:monospace;white-space:pre}</style></head><body>
<h1>File manager</h1>
<p><button id="info">Roots</button><button id="note">New note</button><button id="refresh">List</button>
<button id="open">Open…</button><button id="save">Save as…</button><button id="remove">Delete note</button><button id="folder">Folder…</button><button id="many">Several…</button><button id="big">Write a mebibyte</button><button id="burst">List at once</button></p>
<p id="out">ready</p><p id="list"></p><script>
const fs = window.napplet.fs;
const out = (text) => { document.getElementById('out').textContent = text; };
const fail = (error) => out('refused: ' + (error && (error.code || error.message || error)));
const b64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const text = (data) => new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
async function walk(path, depth) {
  const lines = [];
  for (const entry of (await fs.list(path)).sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push('  '.repeat(depth) + (entry.kind === 'directory' ? entry.name + '/' : entry.name + ' (' + entry.size + ' B)'));
    if (entry.kind === 'directory') lines.push(...await walk(entry.path, depth + 1));
  }
  return lines;
}
async function refresh() { document.getElementById('list').textContent = (await walk('/files', 0)).join('\\n') || '(empty)'; }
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
    const read = await fs.read(picked.entries[0].path);
    out('opened ' + picked.entries[0].path + ': ' + text(read.data));
  } catch (error) { fail(error); }
};
document.getElementById('save').onclick = async () => {
  try {
    const picked = await fs.pickSaveFile({ suggestedName: 'copy.txt' });
    await fs.write(picked.entries[0].path, b64('A copy'));
    out('saved to ' + picked.entries[0].path); await refresh();
  } catch (error) { fail(error); }
};
document.getElementById('folder').onclick = () => fs.pickDirectory().then((picked) => out('folder ' + picked.entries[0].path), fail);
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
  const box = settings.getByRole('checkbox', { name: 'Let applets keep files in this browser' });
  await (on ? box.check() : box.uncheck());
  if (shot) await proof(page, shot);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
}

test('files are off until switched on in Settings, then an applet saves, lists, opens and saves through the picker', async ({ page }) => {
  const applet = await signIn(page);
  const settings = await openSettings(page, 'Files');
  await expect(settings.getByRole('checkbox', { name: 'Let applets keep files in this browser' })).not.toBeChecked();
  await proof(page, '01-settings-files-off');
  await settings.getByRole('checkbox', { name: 'Let applets keep files in this browser' }).check();
  await expect(settings.getByRole('status')).toContainText('Applets get them after a reload');
  await proof(page, '02-settings-files-on-reload');
  await settings.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible({ timeout: 20_000 });

  const frame = await runApplet(page, applet, '03-applet-review-asks-for-your-files');
  await frame.locator('#info').click();
  await expect(frame.locator('#out')).toHaveText('/files Files: read,list,write,create,delete,watch');
  await frame.locator('#note').click();
  await expect(frame.locator('#out')).toHaveText('saved 27 bytes');
  await expect(frame.locator('#list')).toHaveText('notes/\n  hello.txt (27 B)');
  await proof(page, '04-applet-saved-and-listed');

  await frame.locator('#open').click();
  const picker = page.getByRole('dialog', { name: 'Choose a file' });
  await expect(picker).toBeVisible();
  await expect(picker).toContainText('A note to read');
  await picker.getByRole('button', { name: /^notes/ }).click();
  await picker.getByRole('button', { name: /^hello\.txt/ }).click();
  await proof(page, '05-shell-picker-choose-a-file');
  await picker.getByRole('button', { name: 'Choose' }).click();
  await expect(frame.locator('#out')).toHaveText('opened /files/notes/hello.txt: Hello from the file manager');

  await frame.locator('#open').click();
  await page.getByRole('dialog', { name: 'Choose a file' }).locator('input[type=file]').setInputFiles({ name: 'from-device.txt', mimeType: 'text/plain', buffer: Buffer.from('Brought in from the device') });
  await expect(page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: /^from-device\.txt/ })).toHaveAttribute('aria-pressed', 'true');
  await proof(page, '06-shell-picker-added-from-device');
  await page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'Choose' }).click();
  await expect(frame.locator('#out')).toHaveText('opened /files/from-device.txt: Brought in from the device');

  await frame.locator('#save').click();
  const save = page.getByRole('dialog', { name: 'Save a file' });
  await expect(save.getByRole('textbox', { name: 'Name' })).toHaveValue('copy.txt');
  await save.getByRole('button', { name: /^notes/ }).click();
  await proof(page, '07-shell-picker-save-a-file');
  await save.getByRole('button', { name: 'Save' }).click();
  await expect(frame.locator('#out')).toHaveText('saved to /files/notes/copy.txt');

  await frame.locator('#folder').click();
  const folder = page.getByRole('dialog', { name: 'Choose a folder' });
  await folder.getByRole('button', { name: /^notes/ }).click();
  await proof(page, '10-shell-picker-choose-a-folder');
  await folder.getByRole('button', { name: 'Use this folder' }).click();
  await expect(frame.locator('#out')).toHaveText('folder /files/notes');

  await frame.locator('#many').click();
  const many = page.getByRole('dialog', { name: 'Choose files' });
  await many.getByRole('button', { name: /^from-device\.txt/ }).click();
  await many.getByRole('button', { name: /^notes/ }).click();
  await many.getByRole('button', { name: /^hello\.txt/ }).click();
  await many.getByRole('button', { name: /^copy\.txt/ }).click();
  await proof(page, '11-shell-picker-choose-files');
  await many.getByRole('button', { name: 'Choose' }).click();
  await expect(frame.locator('#out')).toHaveText('picked /files/from-device.txt /files/notes/hello.txt /files/notes/copy.txt');

  await frame.locator('#open').click();
  await page.getByRole('dialog', { name: 'Choose a file' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(frame.locator('#out')).toHaveText('refused: cancelled');

  await switchFiles(page, false, '08-settings-files-switched-off');
  await frame.locator('#refresh').click();
  await expect(frame.locator('#out')).toHaveText(/^refused: /);
  await proof(page, '09-applet-refused-once-switched-off');
});

test('the files outlive a reload, kept in this browser', async ({ page }) => {
  const applet = await signIn(page);
  await switchFiles(page, true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible({ timeout: 20_000 });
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

test('the preview keeps no files, and says so in Settings', async ({ page }) => {
  await page.goto(`${base}/app/?preview=1`);
  await page.getByRole('button', { name: 'Try the preview' }).click();
  const settings = await openSettings(page, 'Files');
  await expect(settings.getByRole('tabpanel', { name: 'Files' })).toContainText('The preview keeps no files.');
  await expect(settings.getByRole('checkbox')).toHaveCount(0);
  await proof(page, '12-settings-files-preview');
});

test('a browser that cannot write its private files is told so, with nothing to switch', async ({ page }) => {
  // Older Safari: the origin-private file system without a page-side writer.
  await page.addInitScript(() => {
    delete (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable;
  });
  await signIn(page);
  const settings = await openSettings(page, 'Files');
  await expect(settings.getByRole('tabpanel', { name: 'Files' })).toContainText('This browser cannot keep files.');
  await expect(settings.getByRole('checkbox')).toHaveCount(0);
  await proof(page, '13-settings-files-unsupported-browser');
});
