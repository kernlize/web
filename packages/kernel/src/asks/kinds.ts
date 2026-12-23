import type { PermissionRequirement } from '@kehto/runtime';
import type { ReplyAnswer, ReplyPrompt } from '@kernlize/messaging';
import type { NostrEvent } from 'applesauce-core/helpers';
import type { SettingsPrompt } from '../applets/applet-config.js';
import type { NoticeKind } from '../notifications/types.js';
import type { DownloadQuestion, FilePickAnswer, FilePickQuestion, UploadDetails } from './facts.js';
import type { AppletIdentity, AppletPointer, ConsentSummary, FirewallChoice, FirewallSummary, HandlerChoice, HandlerPrompt } from '../types.js';

/**
 * What the person answered when asked to sign for an applet: refuse, allow this one write, or let
 * this window's routine writes through for one of the offered lease lengths (D-092).
 *
 * @example
 * ```ts
 * const answer: SignAnswer = { leaseMs: 5 * 60_000 }; // allow, and stop asking about routine writes for five minutes
 * ```
 */
export type SignAnswer = 'deny' | 'once' | { readonly leaseMs: number };

/**
 * Every question the kernel puts to the person, by kind: the facts the host receives, kernl's own
 * wording, and the answer it gives back (D-067). A host draws each kind it registers in
 * `KernlHost.asks`; one it does not register is refused.
 */
export interface AskKinds {
  /**
   * Signing a write an applet asked for. `facts.leaseChoicesMs` lists the lease lengths a timed
   * answer may take, and is present only when a timed answer covers the write, which is to say
   * when it is not destructive: a replacing or erasing write is asked about every time.
   */
  readonly 'sign.replace': {
    readonly facts: { readonly draft: NostrEvent; readonly before?: NostrEvent; readonly leaseChoicesMs?: readonly number[] };
    readonly text: ConsentSummary;
    readonly answer: SignAnswer;
  };
  /** Putting a file an applet chose on the person's file servers. */
  readonly 'upload.file': { readonly facts: UploadDetails; readonly text: ConsentSummary; readonly answer: boolean };
  /** A download program acting for an applet. The question is words only: no address, path or credential. */
  readonly 'download.add': { readonly facts: { readonly question: DownloadQuestion; readonly exposesAddress: boolean }; readonly text: ConsentSummary; readonly answer: boolean };
  /** A direct session with other people, who learn the person's network address. */
  readonly 'connection.direct': { readonly facts: { readonly requirements: readonly PermissionRequirement[] }; readonly text: ConsentSummary; readonly answer: boolean };
  /** A request a firewall rule says to ask about, such as opening a link. `undefined` dismisses it, and with no renderer it is refused (D-056). Withdrawn after ten minutes. */
  readonly 'firewall.approve': { readonly facts: FirewallSummary; readonly text: { readonly title: string }; readonly answer: FirewallChoice | undefined };
  /** Review the applet a link names before it runs: the host resolves and verifies the address, then shows what it found. False cancels without installing or opening it. */
  readonly 'link.open-applet': { readonly facts: { readonly source: string; readonly pointer: Extract<AppletPointer, { kind: 'address' }> }; readonly text: { readonly title: string }; readonly answer: boolean };
  /** Which applet takes a request one applet made of another. `undefined` cancels it; with no renderer kehto refuses a request no default settles. */
  readonly 'intent.choose-handler': { readonly facts: HandlerPrompt; readonly text: { readonly title: string }; readonly answer: HandlerChoice | undefined };
  /** Which provider carries a reply to someone who wrote through another. `undefined` dismisses it, which stops the send; with no renderer the order picks. */
  readonly 'messaging.choose-reply': { readonly facts: ReplyPrompt; readonly text: { readonly title: string }; readonly answer: ReplyAnswer | undefined };
  /** An applet's settings form. It asks nothing back; without a renderer the `config` domain is not offered (D-036). */
  readonly 'settings.present': { readonly facts: SettingsPrompt; readonly text: { readonly title: string }; readonly answer: void };
  /**
   * Whether an applet may notify the person beyond the quiet delivery its grant allows (D-081).
   * `allow` is kept for this exact code, `never` mutes the applet, `later` and `undefined` keep it
   * quiet for the session. Withdrawn at the firewall's deadline.
   */
  readonly 'notify.permission': { readonly facts: { readonly kind?: NoticeKind }; readonly text: { readonly title: string; readonly body: string }; readonly answer: NotifyPermissionAnswer | undefined };
  /** Which files the person picks for an applet, or where it saves one (NAP-FS pickers). `undefined` cancels; with no renderer every picker is cancelled. */
  readonly 'fs.pick': { readonly facts: FilePickQuestion; readonly text: { readonly title: string }; readonly answer: FilePickAnswer | undefined };
}

/** The person's answer to an applet asking to notify them. */
export type NotifyPermissionAnswer = 'allow' | 'later' | 'never';

/** The name of an ask kind. */
export type AskKind = keyof AskKinds;

/** The answer a kind's renderer gives. */
export type AskAnswer<K extends AskKind> = AskKinds[K]['answer'];

/** What `Ask.signal` is: aborted when the question is withdrawn. Only the firewall's questions are withdrawn. */
export interface AskSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** One question to the person: who asks, the facts, and kernl's own wording, which a host may reword. */
export interface Ask<K extends AskKind = AskKind> {
  readonly kind: K;
  /** The window that asked. The answer applies to it only, and is discarded once it has closed. */
  readonly windowId?: string;
  /** The exact applet that asked, by name and hash. */
  readonly applet?: AppletIdentity;
  readonly facts: AskKinds[K]['facts'];
  readonly defaultText: AskKinds[K]['text'];
  /** Aborts when the question is withdrawn; close the prompt then. */
  readonly signal?: AskSignal;
}

/** Draws one kind of question and resolves with the person's answer. */
export type AskRenderer<K extends AskKind> = (ask: Ask<K>) => AskAnswer<K> | Promise<AskAnswer<K>>;

/** The renderers a host registers, one per kind it draws. */
export type AskRenderers = { readonly [K in AskKind]?: AskRenderer<K> };

/**
 * Every ask kind, in a fixed order.
 *
 * @example
 * ```ts
 * ASK_KINDS.includes('sign.replace'); // true
 * ```
 */
export const ASK_KINDS: readonly AskKind[] = Object.freeze(['sign.replace', 'upload.file', 'download.add', 'connection.direct', 'firewall.approve', 'link.open-applet', 'intent.choose-handler', 'messaging.choose-reply', 'settings.present', 'notify.permission', 'fs.pick']);

/**
 * The answer each kind gets when no renderer draws it, when its renderer fails, or when the window
 * that asked has closed: never an allow (D-067).
 *
 * @example
 * ```ts
 * ASK_REFUSALS['sign.replace']; // 'deny'
 * ```
 */
export const ASK_REFUSALS: { readonly [K in AskKind]: AskAnswer<K> } = Object.freeze({
  'sign.replace': 'deny',
  'upload.file': false,
  'download.add': false,
  'connection.direct': false,
  'firewall.approve': undefined,
  'link.open-applet': false,
  'intent.choose-handler': undefined,
  'messaging.choose-reply': undefined,
  'settings.present': undefined,
  'notify.permission': undefined,
  'fs.pick': undefined,
});
