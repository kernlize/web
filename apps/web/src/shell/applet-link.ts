import type { AppletSummary, ShellKernl } from './contract';

/** Already installed means the same verified artifact (not only the same address) can run with its current grants. */
export function alreadyGranted(kernl: {
  readonly intents: Pick<ShellKernl['intents'], 'installed'>;
  readonly grants: Pick<ShellKernl['grants'], 'get' | 'baselineDomains' | 'availableDomains'>;
}, target: AppletSummary): boolean {
  const installed = kernl.intents.installed().some((entry) => entry.catalogId === target.manifest.catalogId && entry.artifactHash === target.identity.hash);
  if (!installed) return false;
  const grant = kernl.grants.get(target.identity);
  if (!grant || grant.blocked) return false;
  const offered = kernl.grants.availableDomains();
  const granted = [...kernl.grants.baselineDomains(), ...grant.domains];
  const required = [...target.requires, ...(target.manifest.archetypes.length ? ['intent'] : [])];
  return required.every((domain) => offered.includes(domain) && granted.includes(domain) && !grant.withheld.includes(domain));
}
