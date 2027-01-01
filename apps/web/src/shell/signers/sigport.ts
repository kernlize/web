import type { IAccount } from 'applesauce-accounts';
import { OkxIdentity, type SignInDetection, type WalletState } from '@kernlize/core';
import { createAccounts, defineAdapter, providerState, type ActionContext, type Adapter, type AppInfo, type Availability, type Detected, type PageScope, type Plan, type PlannedOption, type View } from '@sigport/core';
import { extension } from '@sigport/core/adapters/extension';
import { guest } from '@sigport/core/adapters/guest';
import { local } from '@sigport/core/adapters/local';
import { metamask } from '@sigport/core/adapters/metamask';
import { onekey } from '@sigport/core/adapters/onekey';
import { passkey } from '@sigport/core/adapters/passkey';
import { readonly } from '@sigport/core/adapters/readonly';
import { remote, type RemoteOptions } from '@sigport/core/adapters/remote';
import { planSignIn, type SignInMethod, type SignInOption, type SignInPlan } from '@kernlize/ui-model';
import type { SignerContext, SignerModule, SignerSession } from './contract';
import { MIN_PASSWORD, OFFLINE_POOL, SNAP_OPTIONS, pairingRelays, throwawayName } from './shared';

/** kernl's passkey derivation, so a passkey made through either signer gives the same key (sigport's "Coming from kernl"). */
export const KERNL_PASSKEY = { salt: 'kernl passkey identity v1', info: 'kernl secp256k1 key v1', rpName: 'kernl' } as const;
/** How long a wallet has to announce itself, as kernl's detection waits. */
const WAIT_MS = 300;

/** sigport's adapter ids against the rows of kernl's list. */
const METHOD_OF: Readonly<Record<string, SignInMethod>> = {
  extension: 'extension',
  remote: 'remote',
  metamask: 'metamask',
  onekey: 'onekey',
  okx: 'okx',
  passkey: 'passkey',
  local: 'create',
  readonly: 'readonly',
  guest: 'look',
};

/** The rows of kernl's list against sigport's adapter ids. */
const ADAPTER_OF: Readonly<Record<SignInMethod, string>> = {
  extension: 'extension',
  metamask: 'metamask',
  onekey: 'onekey',
  okx: 'okx',
  passkey: 'passkey',
  remote: 'remote',
  create: 'local',
  readonly: 'readonly',
  look: 'guest',
};

/**
 * The adapters whose detection, account types and unlocking do not depend on the screen. The
 * remote signer and the throwaway take the screen's relays and mode, so each session makes its own.
 * The extension and the remote signer get no app lists: kernl's list has no square that opens one.
 */
const passkeys = passkey({ ...KERNL_PASSKEY, defaultName: 'kernl' });
const locals = local({ minPassword: MIN_PASSWORD });
/**
 * OKX Wallet, which kernl still offers and sigport dropped (sigport/sigport#15): a sigport adapter
 * over kernl's own OKX identity, so the row, its states and the identities it keeps stay kernl's.
 */
export const okx = (): Adapter =>
  defineAdapter({
    id: 'okx',
    kind: 'wallet',
    label: 'OKX Wallet',
    note: 'Key from your wallet',
    links: { info: 'https://web3.okx.com/build/docs/sdks/chains/nostr/provider', download: 'https://web3.okx.com/download' },
    notes: { missing: 'Not installed', outdated: 'Needs an update', unsupported: "Can't sign here" },
    accounts: [OkxIdentity],
    detect: ({ scope }) => providerState((scope as { okxwallet?: { nostr?: unknown } }).okxwallet?.nostr as never),
    connect: () => OkxIdentity.connect(),
  });

export const ADAPTERS: readonly Adapter[] = [
  extension({ apps: false }),
  remote({ apps: false }),
  metamask(SNAP_OPTIONS),
  onekey(),
  okx(),
  passkeys,
  locals,
  readonly(),
  guest(),
];

type RemotePool = NonNullable<RemoteOptions['pool']>;

/** How kernl introduces itself to a signer app, as kernl's own pairing code does. */
export const APP = (): AppInfo => {
  const url = (globalThis as { location?: Location }).location?.origin;
  return { name: 'kernl', ...(url ? { url } : {}) };
};

function context(values: Readonly<Record<string, string>> = {}, signal: AbortSignal = new AbortController().signal): ActionContext {
  return { values, signal, scope: globalThis as PageScope, app: APP() };
}

const viewOf = (adapter: Adapter): View | undefined => (typeof adapter.view === 'function' ? adapter.view(APP()) : adapter.view);

/**
 * Run one of an adapter's view actions, as sigport's own panel does on a click.
 *
 * @param adapter - The adapter whose view holds the action.
 * @param actionId - The action's id.
 * @param values - The view's field values.
 * @returns The identity the action made.
 * @throws `unavailable:<adapter>-<action>` when there is no such action, or it made none.
 * @example
 * ```ts
 * const account = await act(local(), 'create', { password, confirm: password });
 * ```
 */
export async function act(adapter: Adapter, actionId: string, values: Readonly<Record<string, string>> = {}): Promise<IAccount> {
  const action = viewOf(adapter)?.actions?.find((entry) => entry.id === actionId);
  if (!action) throw new Error(`unavailable:${adapter.id}-${actionId}`);
  const account = await action.run(context(values));
  if (!account) throw new Error(`unavailable:${adapter.id}-${actionId}`);
  return account;
}

async function detect(adapter: Adapter, scope: PageScope): Promise<Detected> {
  let availability: Availability = 'ready';
  try {
    availability = adapter.detect ? await adapter.detect({ scope, waitMs: WAIT_MS }) : 'ready';
  } catch {
    availability = 'unsupported';
  }
  return { id: adapter.id, kind: adapter.kind, availability, ...(adapter.links ? { links: adapter.links } : {}) };
}

/**
 * sigport's planned rows as rows of kernl's list; a row of an adapter kernl's list has no place for is left out.
 *
 * @param options - Rows of sigport's plan.
 * @returns The same rows in kernl's terms.
 * @example
 * ```ts
 * rowsOf([{ id: 'local', kind: 'create', emphasis: 'quiet', usable: true }]); // [{ method: 'create', ... }]
 * ```
 */
export function rowsOf(options: readonly PlannedOption[]): SignInOption[] {
  return options.flatMap((option) => {
    const method = METHOD_OF[option.id];
    if (!method) return [];
    // `possible` is OneKey over USB, which kernl's list does not offer and these adapters are not given.
    const state = option.state as SignInOption['state'];
    return [{ method, emphasis: option.emphasis, usable: option.usable, ...(state ? { state } : {}), ...(option.link ? { link: option.link } : {}) }];
  });
}

/**
 * What kernl's list reads from what sigport's adapters found in the page: the extension and the
 * passkey are present or not, and a wallet is ready, out of date, unable to sign or not here.
 *
 * @param detected - What sigport's adapters found in the page.
 * @returns The same page in kernl's terms.
 * @example
 * ```ts
 * kernlDetection([{ id: 'extension', kind: 'extension', availability: 'ready' }]).extension; // true
 * ```
 */
export function kernlDetection(detected: readonly Detected[]): SignInDetection {
  const state = (id: string): WalletState => {
    const availability = detected.find((entry) => entry.id === id)?.availability;
    return availability === 'ready' || availability === 'outdated' || availability === 'unsupported' ? availability : 'missing';
  };
  return {
    extension: state('extension') === 'ready',
    metamask: state('metamask'),
    onekey: state('onekey'),
    okx: state('okx'),
    passkey: state('passkey') === 'ready' ? 'ready' : 'unsupported',
  };
}

/** kernl's rows as rows of sigport's plan; a row of an adapter sigport did not look at is left out. */
function plannedRows(options: readonly SignInOption[], detected: readonly Detected[]): PlannedOption[] {
  return options.flatMap((option) => {
    const id = ADAPTER_OF[option.method];
    const kind = detected.find((entry) => entry.id === id)?.kind;
    if (!kind) return [];
    return [{ id, kind, emphasis: option.emphasis, usable: option.usable, ...(option.state ? { state: option.state } : {}), ...(option.link ? { link: option.link } : {}) }];
  });
}

/**
 * Order the ways in with kernl's list, in sigport's terms: sigport's own panel draws the same ways
 * in the same order as kernl's screen (D-098).
 *
 * @param detected - What sigport's adapters found in the page.
 * @returns The list as rows of sigport's plan.
 * @example
 * ```ts
 * createSigport({ adapters: ADAPTERS, plan: kernlPlan });
 * ```
 */
export function kernlPlan(detected: readonly Detected[]): Plan {
  const plan = planSignIn(kernlDetection(detected));
  return { shown: plannedRows(plan.shown, detected), others: plannedRows(plan.others, detected) };
}

/**
 * Order the ways in with kernl's own list, over what sigport's adapters find in the page.
 *
 * @param scope - The page to read; `globalThis` by default.
 * @returns The list in kernl's terms.
 * @example
 * ```ts
 * const plan = await sigportPlan();
 * plan.shown[0]?.method; // 'remote'
 * ```
 */
export async function sigportPlan(scope: PageScope = globalThis as PageScope): Promise<SignInPlan> {
  return planSignIn(kernlDetection(await Promise.all(ADAPTERS.map((adapter) => detect(adapter, scope)))));
}

/**
 * Sign in with one click through the adapter of this id.
 *
 * @param id - The adapter's id.
 * @param adapters - Where to look; sigport's built-in ones by default.
 * @returns The identity.
 * @throws `unavailable:<id>` when no adapter of that id signs in with one click.
 * @example
 * ```ts
 * const account = await connectWith('extension');
 * ```
 */
export async function connectWith(id: string, adapters: readonly Adapter[] = ADAPTERS): Promise<IAccount> {
  const connect = adapters.find((entry) => entry.id === id)?.connect;
  if (!connect) throw new Error(`unavailable:${id}`);
  return connect(context());
}

function open(screen: SignerContext): SignerSession {
  return {
    plan: () => sigportPlan(),
    async connect(method) {
      if (method === 'look') return guest({ name: throwawayName(screen) }).connect();
      return connectWith(method);
    },
    usePasskey: () => act(passkeys, 'use'),
    createPasskey: (name) => act(passkeys, 'create', { name }),
    connectRemote: (code) => act(remote({ apps: false }), 'connect', { code }),
    async pairRemote(show, signal) {
      const { pairing } = remote({ apps: false, relays: pairingRelays(), ...(screen.mode === 'preview' ? { pool: OFFLINE_POOL as RemotePool } : {}) }).view(APP());
      const started = await pairing.start(context({}, signal));
      show(started.uri);
      try {
        return await started.account;
      } catch (reason) {
        // Back was pressed: the person stopped waiting, which is not an error.
        if (signal.aborted) return undefined;
        throw reason;
      }
    },
    // sigport's read-only adapter, finding the person the way the shell does: every form kernl accepts, and the relays an nprofile names.
    readonly: (person) => act(readonly({ locate: (input) => screen.kernl.people.locate(input) }), 'continue', { person }),
    createLocal: (password, confirm) => act(locals, 'create', { password, confirm }),
    async unlock(account, password) {
      if (passkeys.unlock.needs(account)) return passkeys.unlock.run(account);
      const form = locals.unlock.needs(account) ? locals.unlock.view(account).actions?.[0] : undefined;
      await form?.run(context({ password: password ?? '' }));
    },
  };
}

/**
 * sigport as the shell's signer: sigport's adapters, planner and identity types, drawn on kernl's
 * own sign-in screen. Identities are kept where kernl keeps them, so switching either way keeps
 * every remembered one (D-089).
 *
 * @example
 * ```ts
 * const kernl = createKernl({ host, accounts: sigportSigner.accounts?.(host.storage) });
 * const session = sigportSigner.open({ kernl, mode: 'live' });
 * ```
 */
export const sigportSigner: SignerModule = {
  id: 'sigport',
  accounts: (storage) => createAccounts({ storage, namespace: 'kernl', types: ADAPTERS.flatMap((adapter) => adapter.accounts ?? []) }),
  unlockOf(account) {
    if (passkeys.unlock.needs(account)) return 'prompt';
    return locals.unlock.needs(account) ? 'password' : undefined;
  },
  open,
};
