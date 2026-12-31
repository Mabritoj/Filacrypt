/** Bundles each program into one file in dist/, so the images hold no node_modules. */
import { build } from 'esbuild';

await build({
  entryPoints: {
    filament: 'src/filament/main.ts',
    printdesk: 'src/printdesk/main.ts',
    local: 'src/local.ts',
    client: 'src/client/main.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  // The backend's tsconfig.json is where shared packages such as `logger` get their address.
  tsconfig: '../tsconfig.json',
  sourcemap: 'linked',
  logLevel: 'warning',
});
