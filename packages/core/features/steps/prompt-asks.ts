import type { AskRenderers, ConsentSummary, FirewallPrompt, HandlerChoice, HandlerPrompt, SettingsPrompt, SignAnswer } from '@kernlize/core';
import type { ReplyAnswer, ReplyPrompt } from '@kernlize/messaging';

/**
 * Renderers for scenarios that hold a question open and answer it later. Each hands the step a
 * prompt shaped the way the scenario records it, so a step can read the summary and resolve.
 */

/** One recorded consent question: what the person was told, and how to answer it. */
export interface RecordedPrompt {
  readonly summary: ConsentSummary;
  /** Present when the kernel offers timed answers: these are the lease lengths this write may be allowed for. */
  readonly leaseChoicesMs?: readonly number[];
  /** Answer the way this kind is answered: `SignAnswer` for signing, yes or no for the others. */
  resolve(answer: boolean | SignAnswer): void;
}

/**
 * The four kinds the person answers, each drawn as a consent prompt. Signing takes the three
 * answers D-092 gives it; the other three take yes or no.
 */
export function consentAsks(present: (prompt: RecordedPrompt) => void): AskRenderers {
  const yesOrNo = (ask: { readonly defaultText: ConsentSummary }): Promise<boolean> =>
    new Promise((resolve) => present({ summary: ask.defaultText, resolve: (answer) => resolve(answer === true) }));
  return {
    'sign.replace': (ask) =>
      new Promise((resolve) =>
        present({
          summary: ask.defaultText,
          ...(ask.facts.leaseChoicesMs === undefined ? {} : { leaseChoicesMs: ask.facts.leaseChoicesMs }),
          resolve: (answer) => (typeof answer === 'boolean' ? resolve(answer ? 'once' : 'deny') : resolve(answer)),
        }),
      ),
    'upload.file': yesOrNo,
    'download.add': yesOrNo,
    'connection.direct': yesOrNo,
  };
}

/** The firewall's question, withdrawn through the ask's signal. */
export function approvalAsks(present: (prompt: FirewallPrompt) => void): AskRenderers {
  return {
    'firewall.approve': (ask) => new Promise((resolve) => present({ summary: ask.facts, signal: ask.signal as FirewallPrompt['signal'], resolve })),
  };
}

/** The chooser for a request several applets can take. */
export function handlerAsks(choose: (prompt: HandlerPrompt) => Promise<HandlerChoice | undefined>): AskRenderers {
  return { 'intent.choose-handler': (ask) => choose(ask.facts) };
}

/** The question about which provider a reply leaves through. */
export function replyAsks(choose: (prompt: ReplyPrompt) => Promise<ReplyAnswer | undefined>): AskRenderers {
  return { 'messaging.choose-reply': (ask) => choose(ask.facts) };
}

/** An applet's settings form. */
export function settingsAsks(present: (prompt: SettingsPrompt) => void): AskRenderers {
  return { 'settings.present': (ask) => present(ask.facts) };
}
