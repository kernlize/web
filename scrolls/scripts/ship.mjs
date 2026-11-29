// Signs the sample scrolls with a throwaway key into shipped/scrolls.json, for the preview's relays in memory and e2e.
// The key is made fresh on every run and lives only in this process; the built-in store scroll is not shipped, it is in the shell.
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signScroll } from './sign.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SHIPPED = ['follows', 'writing'];

/**
 * Sign the shipped scrolls.
 * @param {{ name: string, template: object }[]} index dist/index.json
 * @param {string} outDir
 */
export function ship(index, outDir = join(root, 'shipped')) {
  const secretKey = generateSecretKey();
  const createdAt = Math.floor(Date.now() / 1000);
  const scrolls = SHIPPED.map((name) => {
    const entry = index.find((item) => item.name === name);
    if (!entry) throw new Error(`missing:${name}`);
    return signScroll(entry.template, secretKey, createdAt);
  });
  const shipped = { publisher: getPublicKey(secretKey), scrolls };
  secretKey.fill(0);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'scrolls.json'), `${JSON.stringify(shipped, null, 2)}\n`);
  return shipped;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { scrolls } = ship(JSON.parse(readFileSync(join(root, 'dist', 'index.json'), 'utf8')), process.argv[2]);
  process.stdout.write(`shipped ${scrolls.length} sample scrolls → scrolls/shipped/scrolls.json\n`);
}
