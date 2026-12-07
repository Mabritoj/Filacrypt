/**
 * Where the shared layer packages live, for the handlers' architecture tests:
 * layers/common/src/<tier>/<package>/. A package's tier is the folder it sits
 * in, so the tests read it from disk rather than keeping their own lists.
 */
import fs from 'fs';
import path from 'path';

export const LAYER_SRC = path.join(__dirname, '..', '..', 'layers', 'common', 'src');

/**
 * - domain: domain services (one per domain; business rules)
 * - data: the only packages that create AWS clients
 * - shared: utilities any tier may use
 */
export type Tier = 'domain' | 'data' | 'shared';
export const TIERS: Tier[] = ['domain', 'data', 'shared'];

/** The package names in one tier, sorted. */
export function packagesIn(tier: Tier): string[] {
  return fs
    .readdirSync(path.join(LAYER_SRC, tier), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Every layer package, in every tier. */
export function allPackages(): string[] {
  return TIERS.flatMap(packagesIn);
}

/** The tier a package is in, or undefined when there is no such package. */
export function tierOf(name: string): Tier | undefined {
  return TIERS.find((tier) => packagesIn(tier).includes(name));
}

/** The package's source folder. */
export function packageDir(name: string): string {
  const tier = tierOf(name);
  if (!tier) throw new Error(`No layer package named ${name} under ${LAYER_SRC}`);
  return path.join(LAYER_SRC, tier, name);
}
