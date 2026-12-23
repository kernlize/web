import { expect, it } from 'vitest';
import type { Signer } from '@kehto/runtime';
import { publishingPubkey } from './kernl-services.js';

const PUBKEY = 'ab'.repeat(32);

function signerWith(keys: { readonly key?: string | Promise<string>; readonly sign?: boolean } = {}): Signer {
  return {
    ...(keys.sign === false ? {} : { signEvent: async () => ({}) as never }),
    ...(keys.key === undefined ? {} : { getPublicKey: () => keys.key as string | Promise<string> }),
  } as Signer;
}

it('reads the known key of the active account without contacting the signer', () => {
  let contacted = false;
  const signer = {
    signEvent: async () => ({}) as never,
    getPublicKey: () => {
      contacted = true;
      return PUBKEY;
    },
  } as Signer;
  expect(publishingPubkey({ getSigner: () => signer, getUserPubkey: () => PUBKEY })).toBe(PUBKEY);
  expect(contacted).toBe(false);
});

it('falls back to the signer key when only the signer is exposed', async () => {
  const signer = signerWith({ key: Promise.resolve(PUBKEY) });
  await expect(Promise.resolve(publishingPubkey({ getSigner: () => signer }))).resolves.toBe(PUBKEY);
  expect(await Promise.resolve(publishingPubkey({ getSigner: () => signer, getUserPubkey: () => null }))).toBe(PUBKEY);
});

it('refuses a session that cannot sign', () => {
  expect(() => publishingPubkey({ getSigner: () => null })).toThrow('denied:read-only');
  expect(() => publishingPubkey({ getSigner: () => signerWith({ sign: false, key: PUBKEY }) })).toThrow('denied:read-only');
});

it('refuses a signer that cannot name its key when no known key is exposed', () => {
  expect(() => publishingPubkey({ getSigner: () => signerWith() })).toThrow('denied:read-only');
  expect(() => publishingPubkey({ getSigner: () => signerWith(), getUserPubkey: () => null })).toThrow('denied:read-only');
});
