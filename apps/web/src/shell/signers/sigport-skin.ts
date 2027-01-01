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
  pairInstead: 'Scan the QR code (Amber)',
  back: 'Back',
  waiting: 'Waiting for the signer to accept…',
  copy: 'Copy pairing code',
} as const;

/** kernl's words on each of sigport's views, by adapter id. */
export const KERNL_VIEWS = {
  remote: { title: 'Connect a remote signer', lede: '', fields: { code: { label: 'Pairing code from your signer app', placeholder: 'bunker://...' } } },
  passkey: { title: 'Passkey', lede: '' },
  readonly: { title: 'Read-only', lede: '', fields: { person: { label: 'Identity', placeholder: 'Paste any form of it' } } },
  local: {
    title: 'Create a local identity',
    lede: '',
    note: 'The key is generated here and encrypted with this password. Lose the password and the identity is gone; nobody can reset it.',
    fields: { password: { label: 'Password (at least 12 characters)' }, confirm: { label: 'Repeat the password' } },
    actions: { create: 'Create and sign in' },
  },
} as const;

/** kernl's sign-in card drawn through the panel's parts: the same rules and custom properties as the shell's own screen, so both themes follow. */
export const KERNL_PARTS = `
sigport-signin.kernl { --sigport-font: inherit; --sigport-mono: var(--font-mono); --sigport-ink: var(--ink); --sigport-muted: var(--ink-muted); --sigport-line: var(--line); --sigport-accent: var(--accent); --sigport-accent-ink: var(--accent-ink); --sigport-bg: var(--bg-raised); --sigport-line-strong: var(--line-strong); --sigport-width: 34rem; }
sigport-signin.kernl::part(card) { background: var(--bg-raised); border: 1px solid var(--line); border-radius: var(--radius); padding: clamp(1.25rem, 4vw, 2.25rem); font-size: 17px; line-height: 1.55; color: var(--ink); -webkit-font-smoothing: auto; overflow: visible; }
sigport-signin.kernl::part(pane) { padding: 0; }
sigport-signin.kernl::part(title) { margin-top: 12px; font-size: clamp(1.6rem, 4vw, 2.2rem); font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; }
sigport-signin.kernl::part(lede) { margin-top: 12px; margin-bottom: 0; font-size: clamp(1.15rem, 2vw, 1.4rem); line-height: 1.45; color: var(--ink-muted); }
sigport-signin.kernl::part(row) { min-height: 3.75rem; padding: 0.6rem 0.9rem; gap: 0.75rem; border-radius: 12px; color: var(--ink); background: var(--bg); border: 1px solid var(--line-strong); }
sigport-signin.kernl::part(row-top) { background: var(--accent-soft); border-color: var(--accent); }
sigport-signin.kernl::part(row-quiet) { background: transparent; border-color: var(--line); color: var(--ink-muted); }
sigport-signin.kernl::part(row-dashed) { background: transparent; border: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); color: var(--ink); }
sigport-signin.kernl::part(row-disabled) { opacity: 0.5; }
sigport-signin.kernl::part(tile) { width: 2.125rem; height: 2.125rem; border-radius: 9px; background: var(--bg-raised); color: var(--ink-muted); }
sigport-signin.kernl::part(tile-onekey), sigport-signin.kernl::part(tile-metamask), sigport-signin.kernl::part(tile-okx) { background: transparent; }
sigport-signin.kernl::part(tile-passkey) { background: var(--ink); color: var(--bg); }
sigport-signin.kernl::part(tile-guest) { background: var(--accent); color: var(--accent-ink); }
sigport-signin.kernl::part(tile-remote) { background: color-mix(in srgb, #8e30eb 22%, var(--bg)); color: #c08af5; }
sigport-signin.kernl::part(tile-extension) { background: #8e30eb; color: #fff; }
sigport-signin.kernl::part(name) { font-weight: 700; font-size: 1rem; }
sigport-signin.kernl::part(note) { font-size: 0.82rem; color: var(--ink-muted); }
sigport-signin.kernl::part(toggle) { min-height: 0; gap: 0.4rem; font-family: var(--font-mono); font-size: 0.8rem; font-weight: 500; line-height: 1; padding: 0.55rem 0.85rem; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--ink); }
sigport-signin.kernl::part(view-title) { margin: 0 0 -2.4px; font-size: 1rem; font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; }
sigport-signin.kernl::part(field) { gap: 0.35rem; font-weight: 400; }
sigport-signin.kernl::part(label) { font-family: var(--font-mono); font-size: 0.72rem; font-weight: 400; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-muted); }
sigport-signin.kernl::part(view-note) { margin: 0; font-size: 17px; line-height: 1.55; color: var(--ink-muted); }
sigport-signin.kernl::part(input) { min-height: 0; padding: 0.65rem 0.8rem; background: var(--bg-sunken); border: 1px solid var(--line-strong); border-radius: 10px; font-family: var(--font-mono); font-size: 0.8rem; font-weight: 400; color: var(--ink); }
sigport-signin.kernl::part(button) { min-height: 0; gap: 0.4rem; font-family: var(--font-mono); font-size: 0.8rem; font-weight: 500; line-height: 1; padding: 0.55rem 0.85rem; border-radius: 999px; }
sigport-signin.kernl::part(back) { min-height: 0; gap: 0.4rem; font-family: var(--font-mono); font-size: 0.8rem; font-weight: 500; line-height: 1; padding: 0.55rem 0.85rem; border-radius: 999px; border-color: transparent; background: transparent; color: var(--ink); }
sigport-signin.kernl::part(button):disabled { opacity: 0.5; }
sigport-signin.kernl::part(qr) { justify-items: start; }
sigport-signin.kernl::part(error) { padding: 0; border-radius: 0; background: none; font-size: 0.9rem; line-height: inherit; color: var(--ink-muted); }
sigport-signin.kernl::part(item-toggle) { padding-top: 0; }
sigport-signin.kernl::part(side) { min-height: 0; border-color: var(--line-strong); border-radius: 12px; background: var(--bg-raised); color: var(--ink); }
`;
