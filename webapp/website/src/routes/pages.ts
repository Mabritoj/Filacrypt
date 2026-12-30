import { lazyPage } from './lazyPage';

export const Setup = lazyPage(() => import('../features/setup/Setup'), 'Setup');
export const InventoryHome = lazyPage(
  () => import('../features/inventory/InventoryHome'),
  'InventoryHome',
);
export const FilamentDetail = lazyPage(
  () => import('../features/filament-detail/FilamentDetail'),
  'FilamentDetail',
);
export const ScanSpool = lazyPage(() => import('../features/scan-spool/ScanSpool'), 'ScanSpool');
export const PrintersPage = lazyPage(
  () => import('../features/printers/PrintersPage'),
  'PrintersPage',
);
export const ProjectsPage = lazyPage(
  () => import('../features/projects/ProjectsPage'),
  'ProjectsPage',
);
export const ProjectPage = lazyPage(
  () => import('../features/projects/ProjectPage'),
  'ProjectPage',
);
export const AccountSettings = lazyPage(
  () => import('../features/account-settings/AccountSettings'),
  'AccountSettings',
);

/** The two pages every visit goes through. */
export function preloadInventoryPages() {
  InventoryHome.preload();
  FilamentDetail.preload();
}
