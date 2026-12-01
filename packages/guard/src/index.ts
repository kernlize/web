/**
 * The guard: every protection kernl places between an applet and the user.
 *
 * Flood control, visibility deferral and the focus-aware rate limiter run in
 * front of the kehto bridge (D-001); the CSP, the insertion lock that completes
 * kehto's nested-context lock (D-014) and the mitigation descriptions feed the
 * mount plan and the grants panel (D-003).
 *
 * @packageDocumentation
 */
export { classifyEnvelope, estimateEnvelopeSize } from './classify.js';
export { createAppletCsp, renderCsp, type AppletCsp } from './csp.js';
export { renderInsertionLockScript } from './insertion-lock.js';
export { createFocusRateLimiter, type FocusRateLimiterOptions } from './focus-rate-limit.js';
export { createIngressGuard, QUARANTINE_WINDOW_MS, type IngressGuardOptions } from './ingress-guard.js';
export { describeMitigations } from './mitigations.js';
export { createGuardConfig, DEFAULT_GUARD_PROFILES, DEFAULT_GUARD_START, defineGuardProfiles, GUARD_OFF, GUARD_PROFILES, scaleGuardLimits } from './profiles.js';
export { createVisibilityGate, type VisibilityGateOptions } from './visibility-gate.js';
export type * from './types.js';
