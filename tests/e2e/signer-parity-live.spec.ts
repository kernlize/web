import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fakeNetwork, generalRelays, installSignerExtension, signApplet } from './live-network';

/**
 * The shell signs in through one signer module or another (D-087), and a person cannot tell which:
 * every sign-in screen, in both palettes and on a phone, is the same picture pixel for pixel. The
 * pairing code and a new identity's key are the only things that differ, because each is new
 * every time; they are masked. Set
 * `SIGNER_PROOFS` to a folder to keep the pictures.
 */

const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
const proofs = process.env.SIGNER_PROOFS;
const SIGNERS = ['kernl', 'sigport'] as const;
const BLANK = '<!doctype html><html><head><meta charset="utf-8"><title>Blank</title></head><body></body></html>';

// Rasterised the same way every time, so two pictures differ only where the page does.
test.use({ viewport: { width: 1280, height: 900 }, launchOptions: { args: ['--disable-gpu', '--disable-lcd-text', '--font-render-hinting=none', '--force-color-profile=srgb', '--disable-partial-raster', '--disable-skia-runtime-opts', '--deterministic-mode'] } });

async function live(page: Page): Promise<void> {
  const applet = signApplet({ servers: ['https://blobs.test'], requires: [], optional: [], html: BLANK });
  await fakeNetwork(page, applet, { 'catalogue.test': 'holds', ...generalRelays('empty') }, { 'blobs.test': 'has' });
}

async function passkeys(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
  });
}

async function installOneKey(page: Page): Promise<void> {
  await installSignerExtension(page);
  await page.addInitScript(() => {
    const win = window as unknown as { nostr?: unknown; $onekey?: { nostr?: unknown } };
    win.$onekey = { nostr: win.nostr };
    delete win.nostr;
  });
}

/** WebAuthn refuses an IP address as a passkey's site, so the shell is opened by name. */
function shell(baseURL: string | undefined, signer: string): string {
  const url = new URL(`${base}/app/?signer=${signer}`, baseURL);
  if (url.hostname === '127.0.0.1') url.hostname = 'localhost';
  return url.href;
}

const listed = (page: Page) => expect(page.getByRole('list', { name: 'Ways to sign in' })).toBeVisible();

/** Each screen: how the browser is set up before the page opens, and how the screen is reached. */
interface Screen {
  readonly name: string;
  readonly setup?: (page: Page) => Promise<void>;
  readonly reach: (page: Page) => Promise<void>;
  readonly phone?: boolean;
}

const SCREENS: readonly Screen[] = [
  { name: 'list-newcomer', setup: passkeys, reach: listed },
  { name: 'list-extension', setup: async (page) => void (await installSignerExtension(page)), reach: listed },
  {
    name: 'list-wallet-others',
    setup: installOneKey,
    reach: async (page) => {
      await listed(page);
      await page.getByRole('button', { name: /Other sign-in options/ }).click();
    },
  },
  { name: 'passkey', setup: passkeys, reach: (page) => page.getByRole('button', { name: /^Passkey/ }).click() },
  { name: 'remote', reach: (page) => page.getByRole('button', { name: /^Remote signer/ }).click() },
  {
    name: 'remote-pairing',
    reach: async (page) => {
      await page.getByRole('button', { name: /^Remote signer/ }).click();
      await page.getByRole('button', { name: 'Or pair from the signer' }).click();
      await expect(page.getByRole('img', { name: 'Pairing code as a QR code' })).toBeVisible();
    },
  },
  {
    name: 'remote-refused',
    reach: async (page) => {
      await page.getByRole('button', { name: /^Remote signer/ }).click();
      await page.getByLabel('Pairing code from your signer app').fill('not-a-code');
      await page.getByRole('button', { name: 'Connect', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'readonly-refused',
    reach: async (page) => {
      await page.getByRole('button', { name: /^Read-only/ }).click();
      await page.getByLabel('Identity').fill('nobody at all');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'create-mismatch',
    reach: async (page) => {
      await page.getByRole('button', { name: /^Create a local identity/ }).click();
      await page.getByLabel(/^Password/).fill('correct horse battery');
      await page.getByLabel('Repeat the password').fill('correct horse battered');
      await page.getByRole('button', { name: 'Create and sign in' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'remembered-unlock',
    reach: async (page) => {
      await page.getByRole('button', { name: /^Create a local identity/ }).click();
      await page.getByLabel(/^Password/).fill('correct horse battery');
      await page.getByLabel('Repeat the password').fill('correct horse battery');
      await page.getByRole('button', { name: 'Create and sign in' }).click();
      await expect(page.getByRole('button', { name: 'Open an applet' })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByLabel('Password')).toBeVisible();
    },
  },
  { name: 'phone-list', phone: true, setup: passkeys, reach: listed },
];

async function picture(page: Page, baseURL: string | undefined, screen: Screen, signer: string, theme: 'light' | 'dark', round: string): Promise<Buffer> {
  if (screen.phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await live(page);
  await screen.setup?.(page);
  await page.goto(shell(baseURL, signer));
  await expect(page.locator('section.signin')).toHaveAttribute('data-signer', signer);
  await screen.reach(page);
  // A logo still loading or a row under the pointer would differ by timing, not by signer.
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    // Text drawn at a fractional scroll offset is antialiased differently; every picture starts from the top.
    (document.activeElement as HTMLElement | null)?.blur();
    document.querySelector('.signin')?.scrollTo(0, 0);
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => (image.complete ? undefined : new Promise((done) => image.addEventListener('load', done, { once: true })))));
  });
  // The card itself, whole: where the page happens to be scrolled after a click is not the signer's doing.
  // Masked: the pairing code, and the key of an identity each run makes anew.
  const random = [page.getByRole('img', { name: 'Pairing code as a QR code' }), page.locator('.signin .row h4'), page.getByRole('heading', { name: /^Unlock / })];
  const take = () => page.locator('.signin .card').screenshot({ animations: 'disabled', caret: 'hide', mask: random, maskColor: '#888' });
  // A screen that is still settling is taken again until two pictures in a row agree, as `toHaveScreenshot` does.
  let shot = await take();
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(150);
    const again = await take();
    if (again.equals(shot)) break;
    shot = again;
  }
  if (proofs) {
    mkdirSync(proofs, { recursive: true });
    writeFileSync(join(proofs, `${screen.name}-${theme}-${signer}${round}.png`), shot);
  }
  return shot;
}

/** How many pixels of two pictures differ by more than a sixteenth in any channel; a different size counts every pixel. */
async function differing(page: Page, first: Buffer, second: Buffer): Promise<number> {
  return page.evaluate(
    async ([a, b]) => {
      const load = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [x, y] = await Promise.all([load(a), load(b)]);
      if (x.width !== y.width || x.height !== y.height) return Math.max(x.width * x.height, y.width * y.height);
      let count = 0;
      for (let index = 0; index < x.data.length; index += 4) {
        const delta = Math.max(Math.abs(x.data[index]! - y.data[index]!), Math.abs(x.data[index + 1]! - y.data[index + 1]!), Math.abs(x.data[index + 2]! - y.data[index + 2]!));
        if (delta > 16) count += 1;
      }
      return count;
    },
    [first.toString('base64'), second.toString('base64')] as const,
  );
}

for (const screen of SCREENS) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${screen.name} (${theme}) is the same picture through every signer`, async ({ browser, baseURL, page: judge }) => {
      const shoot = async (signer: string, round: string): Promise<Buffer> => {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const shot = await picture(await context.newPage(), baseURL, screen, signer, theme, round);
        await context.close();
        return shot;
      };
      // Text lands one of a few ways per load, so each signer is loaded until a pair agrees or the variants are all seen.
      const kernl: Buffer[] = [];
      const sigport: Buffer[] = [];
      let apart = Number.POSITIVE_INFINITY;
      let noise = 0;
      for (let round = 0; round < 4 && apart > noise; round++) {
        kernl.push(await shoot('kernl', round ? `-${round}` : ''));
        sigport.push(await shoot('sigport', round ? `-${round}` : ''));
        for (const theirs of sigport) for (const ours of kernl) apart = Math.min(apart, await differing(judge, ours, theirs));
        for (const [index, ours] of kernl.entries()) for (const other of kernl.slice(index + 1)) noise = Math.max(noise, await differing(judge, ours, other));
      }
      expect(apart, `${screen.name}: sigport differs from kernl in ${apart} pixels at the closest; kernl differs from itself in up to ${noise}`).toBeLessThanOrEqual(noise);
    });
  }
}
