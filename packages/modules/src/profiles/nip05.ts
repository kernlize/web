/** Whether a NIP-05 address names the key that claims it. */
export type Nip05Status = 'valid' | 'invalid' | 'unreachable';

/** Options for {@link createNip05Verifier}. */
export interface Nip05Options {
  /** `fetch` for the domain's `nostr.json`; the global one by default. */
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** The outer bound on a domain that never answers; {@link NIP05_TIMEOUT_MS} by default. */
  readonly timeoutMs?: number;
}

/**
 * The longest a domain is waited for before its address counts as unreachable.
 * An outer bound only: an answer ends the wait at once.
 *
 * @example
 * ```ts
 * createNip05Verifier({ timeoutMs: NIP05_TIMEOUT_MS });
 * ```
 */
export const NIP05_TIMEOUT_MS = 15_000;

const ADDRESS = /^([a-z0-9._-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/;
const HEX_KEY = /^[0-9a-f]{64}$/;
const MAX_BYTES = 1024 * 1024;

function namedKey(document: unknown, name: string): unknown {
  if (typeof document !== 'object' || document === null) return undefined;
  const names = (document as { names?: unknown }).names;
  return typeof names === 'object' && names !== null ? (names as Record<string, unknown>)[name] : undefined;
}

async function lookup(fetcher: NonNullable<Nip05Options['fetch']>, address: string, pubkey: string, timeoutMs: number): Promise<Nip05Status> {
  const parts = ADDRESS.exec(address.trim().toLowerCase());
  if (!parts || !HEX_KEY.test(pubkey)) return 'invalid';
  const [, name = '', domain = ''] = parts;
  // NIP-05: the document is fetched without following redirects, and sent nothing about the person asking.
  const response = await fetcher(`https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(name)}`, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => undefined);
  if (!response?.ok) return 'unreachable';
  const body = await response.text().catch(() => undefined);
  if (body === undefined || body.length > MAX_BYTES) return 'unreachable';
  // A body that is not JSON is a domain that did not answer the question, which is not the same as a no.
  const parsed = await new Response(body).json().then((document: unknown) => ({ document }), () => undefined);
  if (!parsed) return 'unreachable';
  return namedKey(parsed.document, name) === pubkey ? 'valid' : 'invalid';
}

/**
 * Check NIP-05 addresses: `name@domain` is valid for a key when
 * `https://domain/.well-known/nostr.json?name=name` lists that key under the name.
 *
 * A domain that cannot be reached, answers with an error or with something
 * that is not JSON is `unreachable`; one that answers with another key, or
 * none, is `invalid`. Each address and key is asked about once.
 *
 * @param options - The `fetch` to use and the outer bound.
 * @returns The check for an address and the key claiming it.
 * @example
 * ```ts
 * const verify = createNip05Verifier();
 * await verify('ada@example.com', pubkey); // 'valid'
 * ```
 */
export function createNip05Verifier(options: Nip05Options = {}): (address: string, pubkey: string) => Promise<Nip05Status> {
  const fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? NIP05_TIMEOUT_MS;
  const checked = new Map<string, Promise<Nip05Status>>();
  return (address, pubkey) => {
    const key = `${address.trim().toLowerCase()}\n${pubkey}`;
    let status = checked.get(key);
    if (!status) {
      status = lookup(fetcher, address, pubkey, timeoutMs);
      checked.set(key, status);
    }
    return status;
  };
}
