#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const FRAMEWORKS = ['svelte', 'react', 'vue', 'preact', 'solid-js', 'lit'];
export const KEHTO_ALLOWANCES = { guard: ['@kehto/rate-limit'] };
const LEAF_PACKAGES = ['guard', 'messaging', 'bridges'];
/** The view models sit over the core, which composes kehto; they reach kehto only through it. */
const KEHTO_FREE_PACKAGES = [...LEAF_PACKAGES, 'ui-model'];
/** The package of view models a host's UI binds to; nothing it builds on may import it. */
export const VIEW_MODEL_PACKAGE = '@kernlize/ui-model';
/** kernl.run's module list; a host composes it, no package depends on it. */
export const PRESET_PACKAGE = '@kernlize/preset';
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies'];

const PACKAGE_SOURCE = /\.(?:ts|mts|js|mjs)$/;
const APP_SOURCE = /\.(?:ts|mts|js|mjs|svelte|astro)$/;

function sourceFiles(dir, pattern = PACKAGE_SOURCE) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path, pattern);
    return pattern.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : [];
  });
}

/**
 * Collect the module specifiers a source file imports, re-exports or dynamically imports.
 * @param {string} source File contents.
 * @returns {string[]} Specifiers in order of appearance.
 * @example
 * importSpecifiers("import { a } from 'x';\nexport * from 'y';\nawait import('z');"); // ['x', 'y', 'z']
 */
export function importSpecifiers(source) {
  const pattern = /(?:\bimport|\bexport)\s+(?:type\s+)?(?:[\w*\s{},$]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
  return [...source.matchAll(pattern)].map((match) => match[1] ?? match[2]);
}

const packageOf = (specifier) => (specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]);

/**
 * Find source files under `packages/*\/src` that import `nostr-tools`.
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findNostrToolsImports('/repo/packages'); // []
 */
export function findNostrToolsImports(packagesDir) {
  const violations = [];
  for (const slug of packageSlugs(packagesDir)) {
    for (const file of sourceFiles(join(packagesDir, slug, 'src'))) {
      const offending = importSpecifiers(readFileSync(file, 'utf8')).filter((spec) => packageOf(spec) === 'nostr-tools');
      for (const spec of offending) violations.push(`${relative(packagesDir, file)} imports ${spec}; kernl source never imports nostr-tools (D-002)`);
    }
  }
  return violations;
}

/**
 * Find `nostr-tools` imports in the web app's source, Svelte and Astro files included.
 * The shell reaches the protocol only through `@kernlize/*` and applesauce (D-002).
 * @param {string} appSrcDir Absolute path of `apps/web/src`.
 * @returns {string[]} One violation per offending import, with the path relative to the app directory.
 * @example
 * findAppNostrToolsImports('/repo/apps/web/src'); // []
 */
export function findAppNostrToolsImports(appSrcDir) {
  const violations = [];
  for (const file of sourceFiles(appSrcDir, APP_SOURCE)) {
    const offending = importSpecifiers(readFileSync(file, 'utf8')).filter((spec) => packageOf(spec) === 'nostr-tools');
    for (const spec of offending) violations.push(`${relative(join(appSrcDir, '..'), file)} imports ${spec}; the web app never imports nostr-tools (D-002)`);
  }
  return violations;
}

/**
 * Find `@kehto/*` imports in the leaf packages and the view models, allowing only `guard → @kehto/rate-limit`.
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findKehtoImports('/repo/packages'); // []
 */
export function findKehtoImports(packagesDir) {
  const violations = [];
  for (const slug of KEHTO_FREE_PACKAGES) {
    const allowed = new Set(KEHTO_ALLOWANCES[slug] ?? []);
    for (const file of sourceFiles(join(packagesDir, slug, 'src'))) {
      const offending = importSpecifiers(readFileSync(file, 'utf8')).filter((spec) => spec.startsWith('@kehto/') && !allowed.has(packageOf(spec)));
      for (const spec of offending) violations.push(`${relative(packagesDir, file)} imports ${spec}; only the kernel, the modules and @kernlize/core compose kehto (guard may import @kehto/rate-limit)`);
    }
  }
  return violations;
}

function findImportsOf(packagesDir, allowed, target, reason) {
  const violations = [];
  for (const slug of packageSlugs(packagesDir).filter((slug) => !allowed.includes(slug))) {
    for (const file of sourceFiles(join(packagesDir, slug, 'src'))) {
      const offending = importSpecifiers(readFileSync(file, 'utf8')).filter((spec) => packageOf(spec) === target);
      for (const spec of offending) violations.push(`${relative(packagesDir, file)} imports ${spec}; ${reason}`);
    }
  }
  return violations;
}

/**
 * Find imports of the view models from any other package: the layers below them never depend on
 * what a UI binds to (#74).
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findViewModelImports('/repo/packages'); // []
 */
export function findViewModelImports(packagesDir) {
  return findImportsOf(packagesDir, ['ui-model'], VIEW_MODEL_PACKAGE, "only a host's UI depends on the view models");
}

/**
 * Find imports of kernl's preset from any package: the preset is what kernl.run composes, and no
 * package a host installs may pull kernl's whole module list in with it (D-068).
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findPresetImports('/repo/packages'); // []
 */
export function findPresetImports(packagesDir) {
  // `@kernlize/core` re-exports the preset for the one minor it is deprecated (D-068).
  return findImportsOf(packagesDir, ['preset', 'core'], PRESET_PACKAGE, 'nothing published imports the preset (D-068)');
}

/** What sits above the kernel: the packages that hold modules or kernl's own list (D-068). */
export const ABOVE_KERNEL = ['@kernlize/core', '@kernlize/modules', '@kernlize/preset'];
/** What composes the modules: they import neither (D-068). */
export const ABOVE_MODULES = ['@kernlize/core', '@kernlize/preset'];

function findImportsAbove(packagesDir, slug, above, reason) {
  const violations = [];
  const srcDir = join(packagesDir, slug, 'src');
  for (const file of sourceFiles(srcDir)) {
    const outside = (spec) => spec.startsWith('.') && relative(srcDir, join(file, '..', spec)).startsWith('..');
    const offending = importSpecifiers(readFileSync(file, 'utf8')).filter((spec) => above.includes(packageOf(spec)) || outside(spec));
    for (const spec of offending) violations.push(`${relative(packagesDir, file)} imports ${spec}; ${reason}`);
  }
  return violations;
}

/**
 * Find kernel files, tests included, that import module code: a package above the kernel, or a
 * relative path out of the kernel's own sources (D-068).
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findKernelModuleImports('/repo/packages'); // []
 */
export function findKernelModuleImports(packagesDir) {
  return findImportsAbove(packagesDir, 'kernel', ABOVE_KERNEL, 'the kernel imports no module (D-068)');
}

/**
 * Find module files, tests included, that import what composes them: `@kernlize/core`, kernl's
 * preset, or a relative path out of the modules' own sources (D-068).
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findModulesAboveImports('/repo/packages'); // []
 */
export function findModulesAboveImports(packagesDir) {
  return findImportsAbove(packagesDir, 'modules', ABOVE_MODULES, 'a module imports only the kernel and other modules (D-068)');
}

/**
 * Find UI framework dependencies declared by any package manifest.
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per framework entry in any dependency field.
 * @example
 * findFrameworkDependencies('/repo/packages'); // []
 */
export function findFrameworkDependencies(packagesDir) {
  const violations = [];
  for (const slug of packageSlugs(packagesDir)) {
    const manifest = JSON.parse(readFileSync(join(packagesDir, slug, 'package.json'), 'utf8'));
    for (const field of DEPENDENCY_FIELDS) {
      const names = Object.keys(manifest[field] ?? {}).filter((name) => FRAMEWORKS.includes(name));
      for (const name of names) violations.push(`packages/${slug}/package.json lists ${name} in ${field}; published packages have zero framework dependencies (D-004)`);
    }
  }
  return violations;
}

/** What each module owns in `packages/modules/src`, past its `modules/<id>.ts` factory (D-068). */
export const MODULE_SOURCES = {
  bridges: ['bridges/'],
  cache: ['cache/'],
  catalog: ['catalog/'],
  directory: ['relays/directory.ts'],
  downloads: ['downloads/', 'kernl-downloads.ts'],
  files: ['files/'],
  intents: ['intents/', 'kernl-intents.ts'],
  keys: ['keys/'],
  mailboxes: ['relays/mailboxes.ts'],
  messaging: ['messaging/'],
  multiplayer: ['multiplayer/'],
  people: ['people/'],
  profiles: ['profiles/'],
  scrolls: ['scrolls/'],
  social: ['social/'],
};

function moduleOf(local) {
  const factory = /^modules\/([a-z-]+)\.ts$/.exec(local)?.[1];
  if (factory) return factory;
  return Object.keys(MODULE_SOURCES).find((id) => MODULE_SOURCES[id].some((owned) => (owned.endsWith('/') ? local.startsWith(owned) : local === owned)));
}

/**
 * The relative imports a source file takes values from: type-only imports are erased, so they put
 * nothing of another module into a bundle.
 * @param {string} source File contents.
 * @returns {string[]} Specifiers, in order.
 * @example
 * valueImports("import type { A } from './a.js';\nimport { b, type C } from './b.js';"); // ['./b.js']
 */
export function valueImports(source) {
  const pattern = /(?:\bimport|\bexport)\s+(type\s+)?(\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+(?:\s*,\s*\{[^}]*\})?)\s+from\s+['"](\.[^'"]+)['"]/g;
  const typeOnly = (typed, names) => Boolean(typed) || (names.startsWith('{') && names.slice(1, -1).split(',').map((name) => name.trim()).filter(Boolean).every((name) => name.startsWith('type ')));
  return [...source.matchAll(pattern)].filter(([, typed, names]) => !typeOnly(typed, names)).map(([, , , spec]) => spec);
}

/**
 * Find module code that takes values from a module it does not `require`: a host that lists one
 * module bundles only what that module needs (D-068). Type-only imports are free.
 * @param {string} packagesDir Absolute path of the packages directory.
 * @returns {string[]} One violation per offending import.
 * @example
 * findUnrequiredModuleImports('/repo/packages'); // []
 */
export function findUnrequiredModuleImports(packagesDir) {
  const srcDir = join(packagesDir, 'modules', 'src');
  const requiresOf = (id) => {
    const factory = join(srcDir, 'modules', `${id}.ts`);
    const list = existsSync(factory) ? /requires:\s*\[([^\]]*)\]/.exec(readFileSync(factory, 'utf8'))?.[1] : undefined;
    return (list ?? '').split(',').map((name) => name.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  };
  const violations = [];
  for (const file of sourceFiles(srcDir).filter((path) => !path.endsWith('.test.ts'))) {
    const owner = moduleOf(relative(srcDir, file));
    if (!owner) continue;
    for (const spec of valueImports(readFileSync(file, 'utf8'))) {
      const target = moduleOf(relative(srcDir, join(file, '..', spec)).replace(/\.js$/, '.ts'));
      if (target && target !== owner && !requiresOf(owner).includes(target)) violations.push(`${relative(packagesDir, file)} imports ${spec} from the ${target} module, which ${owner} does not require (D-068)`);
    }
  }
  return violations;
}

function packageSlugs(packagesDir) {
  if (!existsSync(packagesDir)) return [];
  return readdirSync(packagesDir).filter((slug) => existsSync(join(packagesDir, slug, 'package.json'))).sort();
}

/**
 * Run every dependency rule against a packages directory and, when given, the web app's source.
 * @param {string} packagesDir Absolute path of the packages directory.
 * @param {string} [appSrcDir] Absolute path of `apps/web/src`.
 * @returns {string[]} All violations.
 * @example
 * checkDependencyRules('/repo/packages', '/repo/apps/web/src'); // []
 */
export function checkDependencyRules(packagesDir, appSrcDir) {
  return [
    ...findNostrToolsImports(packagesDir),
    ...findKehtoImports(packagesDir),
    ...findViewModelImports(packagesDir),
    ...findPresetImports(packagesDir),
    ...findKernelModuleImports(packagesDir),
    ...findModulesAboveImports(packagesDir),
    ...findUnrequiredModuleImports(packagesDir),
    ...findFrameworkDependencies(packagesDir),
    ...(appSrcDir ? findAppNostrToolsImports(appSrcDir) : []),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const violations = checkDependencyRules(
    resolve(new URL('../packages', import.meta.url).pathname),
    resolve(new URL('../apps/web/src', import.meta.url).pathname),
  );
  if (violations.length) {
    console.error(`[check-deps] ${violations.length} violation(s):`);
    for (const violation of violations) console.error(`  - ${violation}`);
    process.exit(1);
  }
  console.log('[check-deps] OK');
}
