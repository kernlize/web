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

/** kernl's sign-in card drawn through the panel's parts; measured from the shell's own screen. */
export const KERNL_PARTS = `
sigport-signin.kernl { --sigport-font: "Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif; --sigport-mono: var(--font-mono); --sigport-ink: var(--ink); --sigport-line: var(--line); --sigport-accent: var(--accent); --sigport-width: 544px; }
sigport-signin.kernl::part(card) { background: rgb(252 250 244); border: 1px solid rgb(220 214 200); border-radius: 14px; padding: 36px; font-size: 17px; line-height: 1.55; }
sigport-signin.kernl::part(title) { margin-top: 13px; font-size: 35.2px; font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; }
sigport-signin.kernl::part(lede) { margin-top: 11px; margin-bottom: 2px; font-size: 22.4px; line-height: 1.45; color: rgb(94 91 83); }
sigport-signin.kernl::part(pane) { padding: 0; }
sigport-signin.kernl::part(row) { padding: 9.6px 14.4px; gap: 12px; border-radius: 12px; border: 1px solid rgb(220 214 200); background: transparent; min-height: 68px; color: rgb(94 91 83); }
sigport-signin.kernl::part(row-top) { background: rgb(154 91 0 / 0.1); border-color: rgb(154 91 0); color: rgb(21 23 27); }
sigport-signin.kernl::part(row-likely) { background: rgb(245 241 232); border-color: rgb(189 182 166); color: rgb(21 23 27); }
sigport-signin.kernl::part(row-dashed) { background: transparent; border: 1px dashed rgb(154 91 0 / 0.55); color: rgb(21 23 27); }
sigport-signin.kernl::part(tile) { width: 34px; height: 34px; border-radius: 9px; background: rgb(252 250 244); color: rgb(94 91 83); }
sigport-signin.kernl::part(tile-passkey) { background: rgb(21 23 27); color: rgb(245 241 232); }
sigport-signin.kernl::part(item-toggle) { font-family: var(--font-mono); font-weight: 600; font-size: 14px; color: rgb(21 23 27); }
sigport-signin.kernl::part(side) { border-color: rgb(189 182 166); background: transparent; }
sigport-signin.kernl::part(tile-guest) { background: rgb(154 91 0); color: rgb(255 250 240); }
sigport-signin.kernl::part(tile-remote) { background: rgb(222 199 233); color: rgb(192 138 245); }
sigport-signin.kernl::part(tile-extension) { background: rgb(142 48 235); color: #fff; }
`;
