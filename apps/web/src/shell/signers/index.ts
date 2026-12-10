import { SIGNER_IDS, type SignerId, type SignerModule } from './contract';

export type { OneClickMethod, SignerContext, SignerId, SignerModule, SignerSession, SignerUnlock } from './contract';
export { SIGNER_IDS } from './contract';

/** The build's signer, `kernl` unless `PUBLIC_KERNL_SIGNER` names another. */
const BUILD_SIGNER: string | undefined = import.meta.env.PUBLIC_KERNL_SIGNER || undefined;

const isSignerId = (value: string | null | undefined): value is SignerId => SIGNER_IDS.includes(value as SignerId);

/**
 * Which signer the shell signs in through: the page's `?signer=` when it names one, else the
 * build's `PUBLIC_KERNL_SIGNER`, else kernl's own. A name the shell does not know is ignored.
 *
 * @param search - The page's query.
 * @param build - The build's choice.
 * @returns The signer's name.
 * @example
 * ```ts
 * signerIdFor(new URLSearchParams('signer=sigport')); // 'sigport'
 * signerIdFor(new URLSearchParams(''), 'sigport'); // 'sigport'
 * signerIdFor(new URLSearchParams('signer=other')); // 'kernl'
 * ```
 */
export function signerIdFor(search: URLSearchParams, build: string | undefined = BUILD_SIGNER): SignerId {
  const asked = search.get('signer');
  if (isSignerId(asked)) return asked;
  return isSignerId(build) ? build : 'kernl';
}

/** Each signer is its own chunk, so a shell carries only the one it signs in through. */
const LOADERS: Readonly<Record<SignerId, () => Promise<SignerModule>>> = {
  kernl: () => import('./kernl').then((module) => module.kernlSigner),
  sigport: () => import('./sigport').then((module) => module.sigportSigner),
  'sigport-panel': () => import('./sigport-panel').then((module) => module.sigportPanelSigner),
};

/**
 * Load the signer module the page and the build ask for (D-089).
 *
 * @param search - The page's query.
 * @returns The signer module.
 * @example
 * ```ts
 * const signer = await loadSigner(new URLSearchParams(location.search));
 * const booted = await boot(host, search, theme, signer);
 * ```
 */
export function loadSigner(search: URLSearchParams): Promise<SignerModule> {
  return LOADERS[signerIdFor(search)]();
}
