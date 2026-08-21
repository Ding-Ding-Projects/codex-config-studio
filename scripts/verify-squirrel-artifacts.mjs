import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactRoot = resolve(root, 'artifacts/squirrel-windows-build4');

async function filesBelow(path) {
  const output = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const absolute = resolve(path, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Artifact path is a symbolic link: ${absolute}`);
    if (entry.isDirectory()) output.push(...await filesBelow(absolute));
    else if (entry.isFile()) output.push(absolute);
  }
  return output;
}

function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function assertPe(bytes, name) {
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error(`${name} has no MZ header.`);
  const offset = bytes.readUInt32LE(0x3c);
  if (bytes.subarray(offset, offset + 4).toString('hex') !== '50450000') throw new Error(`${name} has no PE signature.`);
}

function hasAuthenticodeCertificate(bytes) {
  const peOffset = bytes.readUInt32LE(0x3c);
  const optionalHeader = peOffset + 24;
  const magic = bytes.readUInt16LE(optionalHeader);
  const dataDirectory = magic === 0x20b ? optionalHeader + 112 : magic === 0x10b ? optionalHeader + 96 : -1;
  if (dataDirectory < 0) throw new Error('Setup.exe has an unsupported PE optional-header format.');
  const securityDirectory = dataDirectory + (8 * 4);
  return bytes.readUInt32LE(securityDirectory) !== 0 || bytes.readUInt32LE(securityDirectory + 4) !== 0;
}

const files = await filesBelow(artifactRoot);
const setupCandidates = files.filter((path) => /Setup\.exe$/iu.test(path));
const releaseCandidates = files.filter((path) => basename(path) === 'RELEASES');
const packages = files.filter((path) => /-full\.nupkg$/iu.test(path));
if (setupCandidates.length !== 1) throw new Error(`Expected exactly one Setup.exe, found ${setupCandidates.length}.`);
if (releaseCandidates.length !== 1) throw new Error(`Expected exactly one RELEASES, found ${releaseCandidates.length}.`);
if (packages.length < 1) throw new Error('Expected at least one full .nupkg.');

const releaseText = await readFile(releaseCandidates[0], 'utf8');
for (const packagePath of packages) if (!releaseText.includes(basename(packagePath))) throw new Error(`RELEASES does not reference ${basename(packagePath)}.`);
const setupBytes = await readFile(setupCandidates[0]);
assertPe(setupBytes, basename(setupCandidates[0]));
if (hasAuthenticodeCertificate(setupBytes)) throw new Error('Setup.exe contains an Authenticode certificate table; unsigned output was required.');
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const sourceDirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim().length > 0;
const artifactRecords = [];
for (const path of [setupCandidates[0], releaseCandidates[0], ...packages]) {
  const bytes = await readFile(path);
  artifactRecords.push({ path: relative(root, path).replaceAll('\\', '/'), name: basename(path), bytes: (await stat(path)).size, sha256: sha256(bytes) });
}
const manifest = { schemaVersion: 1, sourceCommit, sourceDirty, unsigned: true, artifacts: artifactRecords };
await writeFile(resolve(root, 'artifacts/installer-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(manifest)}\n`);
