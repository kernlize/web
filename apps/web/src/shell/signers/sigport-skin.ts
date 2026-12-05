/** kernl's words for sigport's panel, where sigport's own differ. */
export const KERNL_STRINGS = {
  label: 'kernl',
  title: 'Who is at the keyboard?',
  lede: 'Your identity stays with you. Applets only ever see what you grant, for as long as you grant it.',
  looking: 'Looking for ways to sign in…',
  remembered: 'Remembered identities',
  signInRemembered: 'Sign in',
  forget: 'Forget',
  orPair: 'Or pair from the signer',
  back: 'Back',
  waiting: 'Waiting for the signer to accept…',
} as const;

/** kernl's palette and type for the panel, read from the shell's own custom properties so both themes follow. */
export const KERNL_SKIN = [
  '--sigport-font: var(--font-sans)',
  '--sigport-mono: var(--font-mono)',
  '--sigport-bg: var(--surface)',
  '--sigport-ink: var(--ink)',
  '--sigport-muted: var(--muted)',
  '--sigport-line: var(--line)',
  '--sigport-accent: var(--accent)',
].join(';');
