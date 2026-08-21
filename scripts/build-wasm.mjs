import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cargoHome = process.env.CARGO_HOME || resolve(process.env.USERPROFILE ?? '', '.cargo');
const cargo = resolve(cargoHome, 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
const wasmBindgen = resolve(cargoHome, 'bin', process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen');
const wasm = resolve(root, 'target/wasm32-unknown-unknown/release/codex_config_studio_engine.wasm');
const output = resolve(root, 'packages/config-engine-wasm/dist');

mkdirSync(output, { recursive: true });
execFileSync(cargo, ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'codex-config-studio-engine'], {
  cwd: root,
  stdio: 'inherit',
});
execFileSync(wasmBindgen, [wasm, '--target', 'web', '--typescript', '--out-dir', output], {
  cwd: root,
  stdio: 'inherit',
});
process.stdout.write(`WASM engine built at ${output}\n`);
