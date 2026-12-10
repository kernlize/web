import type { AccountManager, IAccount } from 'applesauce-accounts';
import type { SignInPlan } from '@kernlize/ui-model';
import type { BootMode, ShellKernl, StorageLike } from '../contract';

/** The signer modules the shell can sign in through (D-089). */
export const SIGNER_IDS = ['kernl', 'sigport', 'sigport-panel'] as const;

/** A signer module's name. */
export type SignerId = (typeof SIGNER_IDS)[number];

/** How a remembered identity is brought back before it can sign: a password form, or a prompt from the click. */
export type SignerUnlock = 'password' | 'prompt';

/** The rows of the sign-in list that sign in with one click. */
export type OneClickMethod = 'extension' | 'metamask' | 'onekey' | 'okx' | 'look';

/** What a signer module is opened with. */
export interface SignerContext {
  readonly kernl: ShellKernl;
  readonly mode: BootMode;
}

/**
 * One sign-in screen's worth of work: what the list offers and how each way in makes an identity.
 * Every method rejects with an `Error` whose message is a reason code (`denied:`, `invalid:`,
 * `unavailable:`) or plain words; the screen turns it into what the person reads.
 */
export interface SignerSession {
  /** The list, read from the page once and never prompting. */
  plan(): Promise<SignInPlan>;
  /** Sign in with one click. Called from the click, since a wallet or passkey prompt needs one. */
  connect(method: OneClickMethod): Promise<IAccount>;
  usePasskey(): Promise<IAccount>;
  createPasskey(name: string): Promise<IAccount>;
  /** Connect with a pairing code the signer app shows. */
  connectRemote(code: string): Promise<IAccount>;
  /** Show a code for the signer app and wait for it; `undefined` once `signal` aborts. */
  pairRemote(show: (code: string) => void, signal: AbortSignal): Promise<IAccount | undefined>;
  readonly(person: string): Promise<IAccount>;
  createLocal(password: string, confirm: string): Promise<IAccount>;
  /** Unlock a remembered identity: with its password, or by prompting. */
  unlock(account: IAccount, password?: string): Promise<void>;
}

/**
 * A way for the shell to sign people in, swapped whole: the identity types it restores, how it
 * unlocks them, and the work behind each row of the sign-in screen. The screen is the shell's own,
 * so every signer module looks the same.
 */
export interface SignerModule {
  readonly id: SignerId;
  /** The account manager the kernel restores and keeps identities with; the kernel's own when left out. */
  accounts?(storage: StorageLike, mode: BootMode): AccountManager;
  /** How a restored identity must be unlocked before it signs; `undefined` when it can sign as it is. */
  unlockOf(account: IAccount): SignerUnlock | undefined;
  open(context: SignerContext): SignerSession;
  /**
   * The signer's own sign-in screen, drawn into `target` in place of the shell's; each identity it
   * signs in is handed to `adopt`. Returns what takes it down. Left out, the shell draws its own.
   */
  screen?(target: HTMLElement, context: SignerContext, adopt: (account: IAccount) => Promise<void>): () => void;
}
