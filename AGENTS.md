# AGENTS.md

Source of truth for agents working in this repository. `CLAUDE.md` is a symlink to it. Read `SOUL.md` first for what kernl is, and `DECISIONS.md` for why the code is shaped the way it is.

## Orientation

```bash
git status && git branch --show-current && git log --oneline -5
pnpm install
pnpm build && pnpm type-check && pnpm test
```

Finish interrupted work before starting new work. Never discard changes you did not make; stash them with a message instead.

## Repository map

| Path | Workspace | Purpose |
|---|---|---|
| `packages/guard` | `@kernlize/guard` | Guard profiles a host may override or extend, ingress flood control, visibility gate, focus-aware rate limiter, CSP profile, mitigation descriptions |
| `packages/messaging` | `@kernlize/messaging` | Messaging provider contract, registry, composite NAP-DM adapter |
| `packages/bridges` | `@kernlize/bridges` | Locator parsing, bridge contract, registry, HTTP bridge with SSRF policy |
| `packages/core` | `@kernlize/core` | Composition root over kehto and applesauce: adapters, applet resolution, mount plan, consent summaries, persistence; the firewall's rules, questions and admission over kehto's `permissions` (`src/firewall/`, D-056); layouts and the window manager, also at `@kernlize/core/wm`; the event cache, also at `@kernlize/core/cache` |
| `packages/ui-model` | `@kernlize/ui-model` | Framework-free view models for a shell's panels over the core: the grants list, and the ask queues and logs as they move from `apps/web` (#74). The core never imports it |
| `apps/web` | `@kernlize/web` | Astro site: landing at `/`, long-form pages under `/about/`, shell at `/app/` |
| `applets/messages` | `@kernlize/applet-messages` | The Messages applet the shell ships: a single-file napplet over the `dm` domain, built with the napplet toolchain (its own `AGENTS.md` applies inside it) |
| `applets/samples` | `@kernlize/applet-samples` | Notes, Pulse and Profiles: three sample napplets from one page, each button a real SDK call; the build signs their manifests with a throwaway key into `shipped/` |
| `scrolls` | `@kernlize/scrolls` | kernl's scrolls (NIP-5C wasm programs) in AssemblyScript: the built-in store scroll and samples, with build, ship and publish scripts; private |
| `docs` | `@kernlize/docs` | VitePress site at `/docs/` |
| `scripts` | | Build, audit and guard scripts |
| `features` | | Cross-package behaviour specs |

## Working rules

### Branch and commit

- Never work on `main`. One `<type>/<slug>` branch per concern. Worktrees go under `~/.worktrees/kernl/<branch-slug>`.
- Conventional Commits, small and atomic, staged by explicit path. Trailer: `Co-Authored-By:` for the authoring agent.
- "Done" means build, type-check, tests, coverage, docs gate and slop gate are green, commits are pushed, and a PR is open.

### Spec before code

- Protocol authority is the canonical NIP-5D text in `nostr-protocol/nips` PR #2303 and the NAP documents in `napplet/naps`. Keep no local copy. When a NAP is ambiguous, record the gap next to the code and prefer an upstream issue over inventing wire format.
- kehto is the runtime authority for how a shell composes. Read the kehto source for the seam you are touching before writing an adapter; the kehto tutorial lags its code.
- Every behaviour is a Gherkin scenario in `features/` before it is an implementation. A scenario you cannot write is a design you have not finished.

### No drift

Code, features, step definitions and docs change in the same PR.

- `pnpm test` must stay green with 100% coverage over `packages/*/src`.
- Every public export has JSDoc with `@param`, `@returns` and `@example`, and a reference page reachable from the docs sidebar. `pnpm docs:check` enforces a page per package with a `| Version | \`x.y.z\` |` row.
- `pnpm check:vocabulary` fails if `apps/web` output names a protocol or says "account". Public copy says applet, identity, network, provider, guard; there are no accounts, only identities (D-047).
- `pnpm check:agent-ready` fails if the built site is missing any agent-discovery artifact.
- `pnpm check:links` fails if any link in the built site, fragment included, does not resolve under the production host's rules in `scripts/pages-host.mjs`. The preview server uses the same rules; never make it more forgiving than production.
- Everything the shell shows is reachable with a wheel, a trackpad or a keyboard, at every window size (D-084). Every e2e test fails if the screen it ends on hides content in a box nothing can scroll; a new surface is added to `tests/e2e/reachable-live.spec.ts` in the PR that adds it. Never fix one surface's clip without that check covering it.
- `pnpm slop` must score 100. `.aislop/config.yml` is pinned; disabling a rule needs a written reason in the config.

### Code conventions

- TypeScript strict, ESM only, `verbatimModuleSyntax`, 2-space indent.
- Kebab-case filenames, PascalCase types, camelCase functions, UPPER_SNAKE constants.
- Published packages have zero framework dependencies and import nothing from `nostr-tools` directly.
- Streams from `@kernlize/core` are rxjs Observables (unsubscribe the `Subscription`); `MessagingBackend.subscribe` returns `{ subscriptionId }`, released with `unsubscribe(id)`. Errors carry a stable, prefixed reason (`denied:`, `invalid:`, `unavailable:`).
- No decorative comments. A comment explains a decision a reader could not infer, and cites the spec clause or `DECISIONS.md` entry when one exists.
- Functions under 120 lines, files under 600, nesting under 4, at most 5 parameters. These are the slop gate's limits.

### Security posture

- Applets load through `srcdoc` only, with `sandbox="allow-scripts"`, the guard's CSP, and `denyNappletControllerAccess`. Never `src`, never `allow-same-origin`.
- Verified bytes come from `@kehto/nip/5d` `resolveNapplet`. Gateways and caches are accelerators, never identity.
- Mount order is register → set environment → observe frame → assign `srcdoc`. Remove the iframe on every revocation reason.
- Keys live only inside applesauce signer instances. kernl never serialises a private key outside `PasswordAccount`.
- Secrets never appear in logs, guard events or consent summaries.
- The guard's limits are the person's setting, `off` included, and remembered (D-086). A host may choose the profiles or build without a guard; nothing else (the sandbox, the CSP, the frame lock, the firewall, consent) may depend on the guard setting.

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | Build every package and shipped applet through turbo |
| `pnpm type-check` | `tsc --noEmit` everywhere |
| `pnpm test` | Features and unit tests with coverage thresholds |
| `pnpm test:applets` | Each shipped applet's own guidance tests, unit tests, type-check and build, and the scrolls' tests |
| `pnpm scrolls:build` / `pnpm scrolls:publish <name> --relay <host> [--yes]` | Build every scroll (and regenerate the built-in in modules) / sign with `SCROLL_SECRET_KEY` and publish; a dry run without `--yes` |
| `pnpm test:e2e` | Playwright against the built site |
| `pnpm docs:dev` / `pnpm docs:check` | VitePress dev server / docs gate |
| `pnpm site:dev` / `pnpm site:build` | Astro dev server / full Pages artifact in `.pages/` |
| `pnpm check:vocabulary` | Public-copy denylist scan |
| `pnpm check:agent-ready` | Agent-discovery artifact audit |
| `pnpm check:links` | Link gate over `.pages/`; `--external` requests outbound links, `--live <url>` asks a deployed site |
| `pnpm slop` | aislop scan |
| `pnpm check` | Everything above that runs without a browser |

## Releases

Changesets. Add one per package whose shipped output changed; on 0.x a breaking change is a `minor` bump. `publish.yml` opens the Version Packages PR through `pnpm version-packages`, which also rewrites the `| Version |` rows in `docs/packages/` so the docs gate passes; `release.yml` is the only publisher: on every push to `main` it asks npm and JSR for each package's version and publishes whatever is missing, so merging the Version Packages PR is the release (`pnpm check:unpublished` shows what it would publish). npm uses `@kernlize/*`; JSR uses `@kernl/*`. Run `pnpm check:packages` and `pnpm check:jsr` before release. See `docs/how-tos/publish-packages.md`.

## Private references

Some design input came from private repositories. Do not name them in code, docs, commits or issues. Lessons are recorded in `DECISIONS.md` without attribution.
