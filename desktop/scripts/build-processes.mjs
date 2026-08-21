import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
await rm(resolve(root, 'dist/main'), { recursive: true, force: true });
await rm(resolve(root, 'dist/preload'), { recursive: true, force: true });

await build({
  entryPoints: [resolve(root, 'src/main/index.ts')],
  outfile: resolve(root, 'dist/main/index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron', 'electron-squirrel-startup'],
  sourcemap: false,
  minify: false,
});

await build({
  entryPoints: [resolve(root, 'src/preload/index.ts')],
  outfile: resolve(root, 'dist/preload/index.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: false,
  minify: false,
});

process.stdout.write('Desktop main and preload bundles built.\n');
