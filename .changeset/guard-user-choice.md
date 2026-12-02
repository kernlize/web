---
"@kernlize/guard": minor
"@kernlize/kernel": minor
"@kernlize/core": minor
"@kernlize/preset": minor
---

The guard is the person's setting (D-086). A fresh shell starts in `balanced`; the person can pick any profile the host offers, or `off`, and the choice is remembered under `kernl:guard:v1`. While off, nothing is counted, held or quarantined; the sandbox, frame locks, verified code, firewall and consent stay on.

Hosts define the profiles: `GuardProfileDefinition`, `DEFAULT_GUARD_PROFILES`, `scaleGuardLimits` and `defineGuardProfiles` let a host override kernl's three or offer four or five of its own, and `KernelOptions.guard.initial` picks where a fresh shell starts. `guard: false` builds a shell with no guard, and `kernl.guard` is then `null`.

Breaking: `GuardProfile` is a string; `KernelOptions.guard.profile` is `initial`; `GuardFacade.config` is `null` while off and the facade gains `profiles`, `initial` and `setting`; `Kernel.guard` is nullable; `GuardPipeline.setProfile` and `profile$` are replaced by `setConfig(config | null)`; `onQuarantine` receives the config whose limit was crossed; `describeMitigations` takes `null` for off and each description has a `scope`.
