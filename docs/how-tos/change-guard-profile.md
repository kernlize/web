# Change the guard profile

A fresh shell starts in `balanced`. The person picks `strict`, `balanced`, `relaxed` or `off` from the guard panel, and the shell remembers the choice: the next boot starts where they left it ([D-086](../decisions.md#d-086)). The setting applies to every window; a setting per applet is planned ([Roadmap](../roadmap.md#_6-guard)). A host chooses which profiles are on offer, overrides their limits and picks where a fresh shell starts, or builds a shell with no guard ([For a host](#for-a-host)). Neither the person nor the host changes the sandbox, the CSP, the frame lock, the firewall or consent ([What a setting cannot change](#what-a-setting-cannot-change)).

## In the shell

1. Open the guard panel from the desktop bar (*Guard · balanced · N*).
2. Under *Profile*, pick a profile, or `off`. *Limits* shows the limit each profile sets, or *off* for each while the guard is off; *Always on* lists the protections no setting changes.
3. The change calls `kernl.guard.setProfile(setting)` and is kept in the host's storage under `kernl:guard:v1` as `{"profile":"<id>"}`. kernl's own counting layers switch at once: the ingress guard, visibility gate and focus-aware rate limiter are rebuilt from the new profile, their counters restart and the window-level messages they held are dropped. kehto's runtime follows too: the rate limiter kernl hands it reads the configuration on every charge, so the new budgets apply to the next request and its counters carry over ([D-056](../decisions.md#d-056)).

With `off`, nothing is counted, held or quarantined: what the guard held is handed on, a hidden window's held requests are released, and the runtime's limiter allows every charge. The bar reads *Guard · off*. Picking a profile again turns the limits back on.

A stored setting the host no longer offers, or one that cannot be read, is ignored, and the shell starts where the host says.

A quarantined applet stays closed whatever the setting: its binding was revoked and its frame removed when it was quarantined. Its window's grants panel offers **Release from quarantine**, which clears kernl's quarantine record for that window (`kernl.guard.release(windowId)`) and the panel's marker; it does not bring the frame back. To run the applet again, press **Reload** in its stopped window: it starts in a fresh frame, in the same window, with a fresh budget.

## For a host

`KernelOptions.guard` takes the profiles on offer and where a fresh shell starts, or `false`:

```ts
import { createKernl, type KernlHost } from '@kernlize/core';
import { DEFAULT_GUARD_PROFILES as d, scaleGuardLimits } from '@kernlize/guard';

declare const host: KernlHost;

// kernl's three profiles, starting in balanced.
createKernl({ host });

// Override a default, add two of your own, and start in one of them.
createKernl({
  host,
  guard: {
    profiles: [
      d.strict,
      { ...d.balanced, limits: { ...d.balanced.limits, ingressBurst: 16 } },
      { id: 'party', summary: 'Games on a shared screen.', limits: scaleGuardLimits(d.strict.limits, 5) },
      d.relaxed,
      { id: 'calm', summary: 'Ten times the strict budgets.', limits: scaleGuardLimits(d.strict.limits, 10) },
    ],
    initial: 'party',
  },
});

// No guard at all.
createKernl({ host, guard: false });
```

- **Profiles.** Each is a `GuardProfileDefinition`: an id the person sees, a one-line summary and `GuardLimits`. `DEFAULT_GUARD_PROFILES` holds kernl's three; `scaleGuardLimits(limits, factor)` multiplies every count, size and rate capacity and keeps the windows and the unfocused multiplier. List as many as the shell needs. The list is checked by `defineGuardProfiles` before anything is opened: an empty list, a repeated id or a profile named `off` refuses the shell (`invalid:guard-profiles-empty`, `invalid:guard-profile-duplicate:<id>`, `invalid:guard-profile-reserved:off`).
- **Where a fresh shell starts.** `initial` is a profile id or `off`. Left out, it is `balanced` for kernl's three and the first listed for a host's own. A start not on offer refuses the shell with `invalid:guard-initial:<id>`. The person's remembered choice wins over it.
- **Off is always offered.** A host cannot hide it while the shell has a guard.
- **No guard.** With `guard: false`, `kernl.guard` is `null`: nothing is counted, held or quarantined, and the web shell shows no guard button or panel. The pipeline still runs for shortcut traffic and the focus the keys module and the media service read.

## In code

A profile becomes a `GuardConfig` through `createGuardConfig`, which takes one of kernl's ids or a definition. The three guard layers each take that config in an options object, together with an optional clock and an event sink:

```ts
import {
  createFocusRateLimiter,
  createGuardConfig,
  createIngressGuard,
  createVisibilityGate,
  type GuardEvent,
  type GuardProfileDefinition,
} from '@kernlize/guard';

function guardFor(profile: GuardProfileDefinition, onEvent: (event: GuardEvent) => void) {
  const config = createGuardConfig(profile);
  return {
    config,
    ingress: createIngressGuard({ config, onEvent }),
    gate: createVisibilityGate({ config, onEvent }),
    rateLimiter: createFocusRateLimiter({ config, onEvent }),
  };
}
```

`now` defaults to `Date.now` in all three; inject it in tests. Switching a mounted window from one profile to another means, at the guard level:

1. Build the three layers from the new config. The layers hold no reference to the profile, so there is no in-place update; the old `IngressGuard`, `VisibilityGate` and `FocusRateLimiter` are replaced.
2. Drain what the old gate and old ingress guard still hold (`drain(windowId)`) and admit it through the new layers, so nothing queued is lost.
3. Call `release(windowId)` on the old ingress guard, or simply drop it: quarantine lives in the guard instance and does not survive the swap.
4. If the shell also hands kehto's runtime a rate limiter, make it read the new `config.rateLimits`. One that reads the configuration on every charge, as `createRuntimeRateLimiter(() => config)` in `@kernlize/kernel` does, needs nothing more; given `null` it allows every charge.

`@kernlize/kernel` does this inside `createGuardPipeline`: `GuardPipeline.setConfig(config)` rebuilds the three layers, clears what they held and re-applies the known visibility of every window, and `setConfig(null)` hands on what they held and sets the layers aside. `GuardFacade.setProfile(setting)` resolves the setting against the profiles on offer, calls `setConfig`, stores the setting under `GUARD_SETTING_KEY` and emits on `profile$`. `GuardFacade.release(windowId)` clears a quarantine record on its own, which does not bring back a frame that was already removed. The [core page](../packages/core.md#the-kernl-surface) documents that surface.

## What a setting cannot change

- The Content Security Policy. `createAppletCsp(profile)` returns the same policy for every profile and for `off`; see [why](../concepts/guard.md#why-csp-never-loosens) and `csp.feature`, scenario "the relaxed profile does not loosen the CSP".
- The sandbox, the frame lock and consent. `planMount` passes the setting only to `createAppletCsp`; `sandbox="allow-scripts"`, the nested-frame lock and the destructive-signing gate never read it.
- The seven protections of scope `always`. `describeMitigations(config)` changes only the `limit` text of the five of scope `limit`, and `describeMitigations(null)` marks those five off.
- Grants and the firewall's rules. A profile is about rate, not authority. [Grant and revoke](./grant-and-revoke.md) covers authority, and [Change the firewall rules](./change-firewall-rules.md) covers what goes ahead without asking.

## What a profile changes

Exact values for every limit and every per-class rate are in [Guard](../concepts/guard.md#profiles). In one line each: `balanced`, where a shell starts, raises strict's headline limits by 1.5× to 2× (`ingressBurst` 8 → 12, `ingressQueue` 64 → 128, `quarantineThreshold` 300 → 420, `hiddenResourceAllowance` 8 → 16, `deferQueue` 200 → 400, envelope caps 64/256 KiB → 128/512 KiB, `unfocusedMultiplier` 0.25 → 0.5) and doubles every rate; `relaxed` goes to 24, 192, 800, 32, 600, 192/768 KiB and 0.75, and triples every rate.
