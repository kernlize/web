import type { GuardConfig, MitigationDescription } from './types.js';

type Provider = MitigationDescription['provider'];

function kib(bytes: number): string {
  return `${bytes / 1024} KiB`;
}

function perWindow(rate: { capacity: number; windowMs: number }): string {
  return `${rate.capacity} per ${rate.windowMs / 1000}s`;
}

function mitigation(id: string, provider: Provider, title: string, summary: string): MitigationDescription {
  return { id, title, summary, enabled: true, scope: 'always', provider };
}

/** A mitigation the profile sets: on with its limit, or off with none while the guard is off. */
function limited(config: GuardConfig | null, described: MitigationDescription, limit: (config: GuardConfig) => string): MitigationDescription {
  const base = { ...described, scope: 'limit' } as const;
  return config ? { ...base, limit: limit(config) } : { ...base, enabled: false };
}

/**
 * Describe every mitigation between an applet and the user, in plain language.
 *
 * The list is what the guard panel renders (D-003). Titles and summaries
 * avoid protocol vocabulary: they say network, applet and account. A
 * mitigation of scope `always` is the kernel's and is on whatever the
 * profile; one of scope `limit` is set by the profile, and is off, with no
 * limit text, while the guard is off (D-086).
 * Each summary claims only what is enforced where D-020 places it. kernl
 * decides each request before the runtime handles it: a burst above the
 * per-second rate, a request over the smaller unfocused budget and an
 * oversized request are described as refused, and a hidden applet's
 * requests as held until it is visible. Quarantine closes the applet before
 * the request that crossed the limit is handled, so that request is
 * described as dropped.
 *
 * @param config - The guard configuration whose limits appear in the text, or `null` while the guard is off.
 * @returns One description per mitigation, in the order the UI shows them.
 * @example
 * ```ts
 * const list = describeMitigations(createGuardConfig('strict'));
 * list.find((m) => m.id === 'ingress-flood')?.limit; // '8 messages per second, 300 per 10s'
 * describeMitigations(null).find((m) => m.id === 'ingress-flood')?.enabled; // false
 * ```
 */
export function describeMitigations(config: GuardConfig | null): readonly MitigationDescription[] {
  return [
    mitigation(
      'zero-network-sandbox',
      'both',
      'Applets cannot reach the network on their own',
      'Every applet runs in a sealed frame with no direct network access, and cannot open a frame of its own inside it. Anything it sends or receives goes through the shell, where you can see it, revoke what you granted, or close the applet.',
    ),
    mitigation(
      'bound-identity',
      'kehto',
      'An applet is only trusted while its connection and code match',
      "The shell ties each running applet to the exact code it verified and the live connection it opened. If either changes, the shell closes it at once. Your grants stay with that exact code; changed code starts with none.",
    ),
    mitigation(
      'verified-artifacts',
      'kehto',
      'Applet code is verified before it runs, and again before reuse',
      'Applet code is only accepted when it matches its published fingerprint. Cached copies are checked again every time they are loaded.',
    ),
    mitigation(
      'replay-detection',
      'kehto',
      'Old or repeated posts are not sent',
      'When the shell posts for an applet, it refuses a post it has already sent in the last half minute, one dated too far in the past, or one dated in the future. A message from a window other than the applet’s own is ignored.',
    ),
    limited(
      config,
      mitigation(
        'rate-limits',
        'both',
        'Applets have a budget for how often they can act',
        'Reading, publishing, messaging, storage and downloads each have an allowance, set before the applet starts. A request over its allowance is refused until the allowance refills. Deletions count against publishing, and are also counted on their own so you can see an applet that deletes a lot.',
      ),
      ({ limits: { rates } }) => `publish ${perWindow(rates['relay:publish'])}, delete ${perWindow(rates['relay:publish:delete'])}, messages ${perWindow(rates['dm:send'])}`,
    ),
    limited(
      config,
      mitigation(
        'focus-tightening',
        'both',
        'Applets you are not using are measured against a smaller budget',
        'When an applet window is not the one you are working in, the shell counts its requests against a smaller allowance. A request over it is refused before it is handled, and the shell tells you; the applet can try again once you switch to it. The budget above still applies.',
      ),
      ({ limits }) => `${limits.unfocusedMultiplier * 100}% of the focused budget`,
    ),
    limited(
      config,
      mitigation(
        'hidden-deferral',
        'kernl',
        'Hidden applets cannot act until you can see them',
        'While an applet is minimised or hidden, the shell holds its requests and handles them, in order, once you can see it again; you can still close it. One that keeps asking for downloads past its allowance is quarantined: the download that crossed the allowance is dropped, the requests it held are discarded, and the shell closes the applet and tells you.',
      ),
      ({ limits }) => `${limits.hiddenResourceAllowance} downloads while hidden`,
    ),
    limited(
      config,
      mitigation(
        'ingress-flood',
        'kernl',
        'Applets that flood the shell are put in quarantine',
        'The shell counts every message an applet sends. Requests in a burst above the per-second rate are refused before they are handled, and the shell tells you; messages that keep the window controllable still get through. An applet that keeps flooding is quarantined: the message that crossed the limit is dropped, and the shell closes the applet and tells you.',
      ),
      ({ limits }) => `${limits.ingressBurst} messages per second, ${limits.quarantineThreshold} per 10s`,
    ),
    limited(
      config,
      mitigation(
        'size-caps',
        'kernl',
        'Oversized requests are refused',
        'The shell measures download and long-running query requests against a maximum size. One that is too large is refused before it is handled, so nothing it asked for is fetched, and the shell tells you.',
      ),
      ({ limits }) => `downloads ${kib(limits.maxResourceEnvelopeBytes)}, queries ${kib(limits.maxSubscribeEnvelopeBytes)}`,
    ),
    mitigation(
      'firewall',
      'both',
      'The firewall decides what an applet may ask for',
      'Every request passes the firewall’s rules. They start by allowing what you granted and asking about each link. Change them in the firewall panel.',
    ),
    mitigation(
      'device-denial',
      'kehto',
      'Applets cannot use your camera, microphone or other devices',
      'No applet reaches a device’s own API. Controllers are the exception you can see: the shell reads them, and hands an applet you granted controllers a snapshot that is only live while its window is the one you are using.',
    ),
    mitigation(
      'destructive-consent',
      'kernl',
      'Deleting or overwriting asks you first',
      "Before the shell signs anything for an applet that overwrites or erases part of your public record (your profile, contacts, connections, lists or any other record a new version replaces, a deletion, or a request to erase your identity), it shows you what changes compared with the current version and waits for your answer. If the current version cannot be loaded, it says so.",
    ),
  ];
}
