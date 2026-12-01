<div align="center">

<br />

<img src="apps/web/public/favicon.svg" width="72" height="72" alt="" />

# kernl

**An opinionated shell for sandboxed applets, built on [kehto](https://github.com/kehto/web).**

The person at the keyboard is the only principal that matters.

![status: alpha](https://img.shields.io/badge/status-alpha-efb449)
![package coverage: 100%](https://img.shields.io/badge/package%20coverage-100%25-0b0b0b)
![slop gate: 100 (clean)](https://img.shields.io/badge/slop%20gate-100%20(clean)-0b0b0b)
![agent readiness: 90](https://img.shields.io/badge/agent%20readiness-90-0b0b0b)
[![license: MIT](https://img.shields.io/badge/license-MIT-0b0b0b)](./LICENSE)

[**Try the shell**](https://kernl.run/app/?preview=1) · [Website](https://kernl.run/) · [Docs](https://kernl.run/docs/) · [About](https://kernl.run/about/) · [Why](https://kernl.run/about/why/)

<br />

</div>

> **Alpha.** kernl is a first draft: the guard, the contracts, the composition over kehto and the shell are real and tested; private, legacy and ratchet messages work for accounts that can encrypt (ratchet sessions are experimental), and downloads, sharing and mail only hand off to apps on your device. The packages are on npm as `@kernlize/*` and on JSR as `@kernl/*`, at 0.x: expect breaking changes between minors. Read [`docs/alpha-status.md`](./docs/alpha-status.md) before relying on anything, and note that the badges are measured by `pnpm check` and an agent-readiness scan, not live CI.

<p align="center">
  <img src=".github/assets/shell.png" alt="The kernl preview shell in its tiled layout: the Notes and Pulse sample applets side by side, Notes granted network access and Pulse not, each listing actions such as Publish a note (no prompt), Update your profile and Delete a note (ask first), with the guard indicator reading strict and no events." width="880" />
</p>

## What it is

kehto is an unopinionated set of packages for building a NIP-5D applet shell. It does not pick a relay library, a signer, a consent model, a layout or a deployment story. kernl picks all of them, and writes each choice down.

| kehto leaves open | kernl decides |
|---|---|
| Event layer | [applesauce](https://applesauce.build) v7, and nothing else |
| Security posture | Every mitigation kehto offers, on by default; the guard starts balanced, and the person sets it, off included |
| Grants | Restrictive. Applets see what the user granted, even which account is signed in, keyed by verified artifact hash |
| Consent | Writes are shown as what they change, not as JSON |
| Messaging | Any reasonable private-message protocol, described truthfully, never ranked |
| Other protocols | Bridged to one identity layer and named by what they do: downloads, sharing, mail |
| Public voice | The website never names a protocol. Protocols are plumbing; the person is the point |

The full reasoning is in [`SOUL.md`](./SOUL.md). Each concrete choice is in [`DECISIONS.md`](./DECISIONS.md).

## What it does

- **Runs applets in a sealed frame.** Verified bytes run in a `srcdoc` frame with `sandbox="allow-scripts"`, a zero-network CSP, no WebRTC and a lock against frames of their own ([D-014](./DECISIONS.md)). A browser spec tries every way out; when the host page can reach a public STUN server, it asserts that it does and that the applet produces no such candidate ([Security posture](./docs/policies/security-posture.md)).
- **Shares your account only when you say so.** An applet is not told which account is signed in until you grant "your account", and every network domain is a separate grant, keyed to the verified build ([Identity and grants](./docs/concepts/identity-and-grants.md)).
- **Asks before it signs anything destructive.** A write that replaces or erases part of your public record is shown as before → after and waits for your answer; routine writes are signed without a prompt ([Consent](./docs/concepts/identity-and-grants.md#consent-for-destructive-writes)).
- **Guards by default, and you set it.** Twelve protections ship on, the guard in its balanced profile; you pick strict, relaxed or off, and the shell remembers ([D-086](./DECISIONS.md)). While it is on, kernl drops oversized requests, bursts and requests over the smaller budget of an applet you are not using before they are handled, holds a hidden applet's requests until you can see it, and quarantines an applet that floods; kehto's runtime counts the same budgets on what it carries out ([Guard](./docs/concepts/guard.md)). The hosted shell boots strict and only you loosen it; an embedding host may choose the starting profile, which changes limits only.
- **A firewall you set the rules for.** kehto's firewall decides every request an applet makes. To begin with, what you granted goes ahead and every link an applet opens outside the shell asks you first; the Firewall panel changes the rules, for every applet or for one, and takes back answers you gave ([The firewall](./docs/concepts/guard.md#the-firewall), [D-056](./DECISIONS.md)).
- **Messages across providers.** One messenger over several private-message providers, each described by its properties and none ranked. Messages are an applet like any other, shipped with the shell; you put the providers in order, and when someone last wrote to you through a different one, the shell asks before it answers for you. Private, legacy and ratchet messages work in the live shell when you sign in with an account whose signer can encrypt (browser extension, remote signer, local account). Ratchet sessions are experimental: your correspondent needs an app that speaks them, and the session keys are kept on this device, locked by your account ([Alpha status](./docs/alpha-status.md#messaging-providers-in-the-live-shell)). Group sessions are experimental too: everyone in the group needs an app that speaks them, and the group's keys change as it talks and as people join or leave ([Messaging](./docs/concepts/messaging.md#protocol-inventory)).
- **Bridges other networks.** Web fetch works behind an SSRF policy (`https` only, private addresses blocked, redirects refused in the browser). Magnet links download inside the shell page over WebRTC, with a Downloads panel to pause, resume, remove and save, or go to an app on your device if you choose that in Settings ([D-017](./DECISIONS.md)). NZB downloads, sharing and mail hand the link to an app on your device after you confirm leaving kernl, because a browser page cannot open the raw TCP sockets their protocols need; kernl connects to nothing for them ([Bridges](./docs/concepts/bridges.md#hand-off-backends)). For applets there is a second route: kernl can drive a download program you already run (Transmission, uTorrent, NZBGet, SABnzbd or slskd) through its own API, asking you before each download, and you can connect one in Settings today. Applets cannot call it until a kehto release lets the shell offer those domains ([Download programs](./docs/concepts/download-programs.md)).
- **A store, and applets that hand work to each other.** The shell lists published applets with loose search and topic bubbles, and still opens any pasted address. When one applet asks another to open a profile or edit a note, the user picks which applet does it, once or always.
- **Previews without an account.** `/app/?preview=1` runs the real kernel and kernl's own modules over relays that live in the page, with a store of three sample applets the build signed; nothing reaches the network ([Run the shell](./docs/tutorials/run-the-shell.md), [D-070](./DECISIONS.md)).

<p align="center">
  <img src=".github/assets/guard.png" alt="The guard panel in the preview: strict, balanced, relaxed and off, with balanced selected and remembered on this device; the five limits the profile sets beside the seven protections that are always on, each in plain words with its limit and whether it is built into the toolkit, added by kernl or both; and the guard's recent events" width="520" />
</p>

## Two ways in

**Run kernl.** Open [kernl.run](https://kernl.run/app/), or deploy the shell yourself: `apps/web` is the kernel under `@kernlize/preset`, every module kernl ships ([Run the shell](./docs/tutorials/run-the-shell.md), [Deploy](./docs/how-tos/deploy.md)).

**Build on its kernel.** Write your own page, with your own UX, over `@kernlize/kernel` and only the modules you want. The kernel keeps what protects the person, whatever you compose: the sandbox, grants tied to the exact code, consent before a destructive write, the guard, the firewall and the seal on messages.

```bash
npm install @kernlize/kernel @kernlize/modules
```

```ts
import { createKernel } from '@kernlize/kernel';
import { messagingModule, privateDm } from '@kernlize/modules/messaging';
import { filesModule } from '@kernlize/modules/uploads';

const kernl = createKernel({ host, modules: [messagingModule({ providers: [privateDm()] }), filesModule()] });
```

[`examples/minimal-host`](./examples/minimal-host) is that page, built from the published packages and tested end to end in CI. [Build a shell with your own UX](./docs/tutorials/build-a-shell.md) walks through it, and [Kernel, modules and presets](./docs/concepts/kernel-modules-and-presets.md) says what the kernel keeps, what each module adds and what each costs.

## Packages

| npm | JSR | Purpose | Docs |
|---|---|---|---|
| [`@kernlize/guard`](./packages/guard) | `@kernl/guard` | Ingress flood control, visibility gating, focus-aware rate limiter, CSP profile, nested-frame lock, mitigation descriptions. Pure. | [guard](./docs/packages/guard.md) |
| [`@kernlize/messaging`](./packages/messaging) | `@kernl/messaging` | Provider contract, registry, composite direct-message adapter, three providers. Pure. | [messaging](./docs/packages/messaging.md) |
| [`@kernlize/bridges`](./packages/bridges) | `@kernl/bridges` | Locator parsing, bridge contract, registry, HTTP bridge with SSRF policy, backend interfaces, hand-off backends, in-page download backend, adapters for five download programs. Pure. | [bridges](./docs/packages/bridges.md) |
| [`@kernlize/kernel`](./packages/kernel) | `@kernl/kernel` | The floor: applet resolve, plan and mount, the guard pipeline, the firewall, grants, signing consent, secrets, the media player, the module host and the ask channel. | [kernel](./docs/packages/kernel.md) |
| [`@kernlize/modules`](./packages/modules) | `@kernl/modules` | kernl's modules over the kernel, one entry per module: messaging, uploads, the store, intents, bridges, downloads, multiplayer, people, profiles, mailboxes, the relay directory, the event cache, the theme, settings, social, keys and the window manager. | [modules](./docs/packages/modules.md) |
| [`@kernlize/preset`](./packages/preset) | `@kernl/preset` | `kernlPreset`, kernl.run's module list; `createKernl`; and `previewPreset`, the same shell over parts that live in the page. | [preset](./docs/packages/preset.md) |
| [`@kernlize/ui-model`](./packages/ui-model) | `@kernl/ui-model` | Framework-free view models for a shell's panels: the grants list, the ask queues and the logs. | [ui-model](./docs/packages/ui-model.md) |
| [`@kernlize/core`](./packages/core) | `@kernl/core` | **Deprecated.** Re-exports kernel, modules and preset for one minor. | [core](./docs/packages/core.md) |

Published packages have zero framework dependencies and never import `nostr-tools` directly. `pnpm check:deps` (`scripts/check-dependency-rules.mjs`) enforces both.

## Layout

```
packages/guard        @kernlize/guard        pure
packages/messaging    @kernlize/messaging    pure
packages/bridges      @kernlize/bridges      pure
packages/kernel       @kernlize/kernel       the floor, over kehto + applesauce
packages/modules      @kernlize/modules      kernl's modules, one entry each
packages/preset       @kernlize/preset       kernl.run's module list, and the preview's
packages/ui-model     @kernlize/ui-model     view models for a shell's panels
packages/core         @kernlize/core         deprecated: re-exports the three above
apps/web              @kernlize/web          Astro site at /, shell at /app/
applets               the applets the shell ships, and the preview's samples
examples/minimal-host a host with its own UX, from the published packages
docs                  @kernlize/docs         VitePress at /docs/
features              shared step support for the package features
tests/e2e             Playwright browser suite
scripts               build, audit and guard scripts
```

## Run it

No install: [open the shell](https://kernl.run/app/) and choose **Just look around**. It signs you in with a throwaway identity, with every published applet in the store. The [preview](https://kernl.run/app/?preview=1) runs the same shell with no network and three sample applets.

From source, for maintainers only during the alpha, because the repository is private (Node 22 or newer, pnpm 10 via `corepack enable`):

```bash
git clone https://github.com/kernlize/web.git kernl && cd kernl   # maintainers only during alpha
pnpm install
pnpm build           # the site imports the built packages
```

Then run each dev server in its own terminal:

```bash
pnpm site:dev        # landing site and shell, http://localhost:4321/app/
pnpm docs:dev        # documentation, http://localhost:5173/docs/
```

In the shell, sign in with a browser extension, a remote signer or a local account, and paste an applet's address. `pnpm docs:dev` serves the Markdown pages only, not the generated API reference; `pnpm site:build && pnpm site:preview` builds the site, the docs and the API reference into `.pages/` and serves them at `http://127.0.0.1:4178/`.

## Write an applet

Applets are ordinary NIP-5D napplets; kernl changes the posture, not the wire format. [Write an applet](./docs/tutorials/write-an-applet.md) builds one, tests it against the guard, publishes it and opens it in the shell. [Applets under kernl](./docs/concepts/applets-under-kernl.md) lists what an applet meets here and how to test against it.

## Check it

```bash
pnpm check
```

That runs, in order: build, type-check, features with 100% coverage, dependency rules, docs gate, site build, public-vocabulary scan, agent-readiness audit, slop gate. `pnpm test:e2e` adds the browser suite, which drives both the preview and the live shell; the live shell runs against relays and blob servers that exist only inside the test browser, so it needs no network. `PLAYWRIGHT_BASE_URL=https://kernl.run pnpm exec playwright test` runs the suite against the live site, and adding `KERNL_PUBLIC_NETWORK=1` also opens the published applets listed in `tests/e2e/shell-live-network.spec.ts` over the public network. `pnpm site:publish` publishes.

## How behaviour is specified

Every behaviour is a Gherkin scenario before it is code. This is an excerpt from [`packages/guard/features/visibility.feature`](./packages/guard/features/visibility.feature); the omitted scenarios are marked with `# …`:

```gherkin
Feature: Visibility gate
  Hidden windows should not fetch or publish while the user cannot see them.
  Their traffic waits and is drained when they return; control messages are
  never held so a hidden window can still be closed or themed.

  Background:
    Given a guard visibility gate using the "strict" profile

  # … two scenarios on what the gate believes about visibility

  Scenario: hidden windows defer everything except control
    When the guard gate marks window "w1" as "hidden"
    Then the guard gate defers "relay:subscribe" for window "w1"
    And the guard gate defers "resource:bytes" for window "w1"
    And the guard gate does not defer "control" for window "w1"

  # … seven more scenarios: visible windows, draining, the full queue, forgetting a window
```

The scenarios specify the gate's own API. In the composed shell an applet's traffic travels over a port kehto owns; kernl's pipeline decides each envelope before the runtime sees it, and kehto holds a hidden window's requests until kernl releases them.

Features live in `packages/*/features/` and run inside vitest through [quickpickle](https://github.com/dnotes/quickpickle). Coverage thresholds are 100% across statements, branches, functions and lines.

## Documentation

The docs are a product. Start at [`docs/index.md`](./docs/index.md), or on the site at [/docs/](https://kernl.run/docs/). Agents can read [`/llms.txt`](https://kernl.run/llms.txt) and [`/docs/llms.txt`](https://kernl.run/docs/llms.txt); every page has a Markdown twin, except the generated API reference, which is HTML only.

| Need | Page |
|---|---|
| Know what works and what does not | [Alpha status](./docs/alpha-status.md) |
| See what each release ships | [Changelog](./docs/changelog.md) |
| Run the shell locally | [Run the shell](./docs/tutorials/run-the-shell.md) |
| Write an applet and open it in kernl | [Write an applet](./docs/tutorials/write-an-applet.md) |
| Write an applet that runs well under kernl | [Applets under kernl](./docs/concepts/applets-under-kernl.md) |
| Build a shell with your own UX on kernl's kernel | [Build a shell with your own UX](./docs/tutorials/build-a-shell.md) |
| Learn what the kernel keeps and what modules add | [Kernel, modules and presets](./docs/concepts/kernel-modules-and-presets.md) |
| Understand the layering | [Architecture](./docs/concepts/architecture.md) |
| Understand what protects the user | [Guard](./docs/concepts/guard.md) |
| Understand grants and identity | [Identity and grants](./docs/concepts/identity-and-grants.md) |
| Add a messaging provider | [Add a messaging provider](./docs/how-tos/add-a-messaging-provider.md) |
| Add a bridge backend | [Add a bridge backend](./docs/how-tos/add-a-bridge-backend.md) |
| Connect a download program | [Connect a download program](./docs/how-tos/connect-a-download-program.md) |
| Fix a failure | [Troubleshooting](./docs/guides/troubleshooting.md) |
| Look up an error reason | [Error reasons](./docs/reference/errors.md) |
| Browse the API | [API reference](./docs/reference/api.md) |
| See why each choice was made | [Decisions](./DECISIONS.md) |

## Relationship to the ecosystem

- [kehto](https://github.com/kehto/web) supplies the runtime, shell adapter, services, ACL, firewall, rate limiter and NIP-5D verification. kernl composes them and takes gaps upstream instead of forking; the first four (kehto/web #397–#400) are released and in use. See [`DECISIONS.md`](./DECISIONS.md) D-001 and D-020.
- The applet format is [NIP-5D](https://github.com/nostr-protocol/nips/pull/2303) with per-domain [NAPs](https://github.com/napplet/naps). Applet-side packages and the format's own site live at [napplet.run](https://napplet.run).
- [applesauce](https://applesauce.build) is the event layer.

Packages use **`@kernlize/*` on npm** and **`@kernl/*` on JSR**, with matching versions. See [publishing](./docs/how-tos/publish-packages.md) for registry setup and release commands.

## Contributing

Read [`AGENTS.md`](./AGENTS.md). It is written for agents and applies to people. Branch per concern, specify behaviour before code, keep docs in the same PR, keep the slop gate at 100.

## License

MIT
