import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const excludedPrefixes = ['node_modules/', 'artifacts/', 'target/', 'desktop/dist/', '.vinext/', '.next/', '.wrangler/'];
const excludedFiles = new Set(['package-lock.json', 'Cargo.lock']);
const textExtensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.rs', '.ps1', '.bat', '.css', '.html', '.md', '.json', '.toml', '.yml', '.yaml']);

function category(path) {
  if (path.startsWith('packages/config-core/src/generated/') || path === 'schema/config.schema.json') return 'Generated';
  if (/(^|\/)(tests?|__tests__)(\/|$)|\.(test|spec)\./u.test(path)) return 'Tests';
  if (['.css', '.html'].includes(extname(path))) return 'Styles and markup';
  if (['.md'].includes(extname(path))) return 'Documentation';
  return 'Source';
}

const rows = new Map();
let grandTotal = 0;
let grandNonBlank = 0;
let agentLines = 0;
let humanLines = 0;
for (const path of files) {
  if (excludedPrefixes.some((prefix) => path.startsWith(prefix)) || excludedFiles.has(path) || !textExtensions.has(extname(path))) continue;
  let content;
  try { content = readFileSync(path, 'utf8').replaceAll('\r\n', '\n'); } catch { continue; }
  const lines = content.length === 0 ? [] : content.endsWith('\n') ? content.slice(0, -1).split('\n') : content.split('\n');
  const total = lines.length;
  const nonBlank = lines.filter((line) => line.trim()).length;
  const key = category(path);
  const current = rows.get(key) ?? { total: 0, nonBlank: 0 };
  current.total += total;
  current.nonBlank += nonBlank;
  rows.set(key, current);
  grandTotal += total;
  grandNonBlank += nonBlank;
  if (key !== 'Generated') {
    try {
      const blame = execFileSync('git', ['blame', '--line-porcelain', 'HEAD', '--', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 128 * 1024 * 1024 });
      const authors = blame.split('\n').filter((line) => line.startsWith('author ')).map((line) => line.slice(7));
      agentLines += authors.filter((name) => name === 'Claude Fable 5').length;
      humanLines += authors.filter((name) => name !== 'Claude Fable 5').length;
    } catch {
      // New files are counted after their first commit; release runs always use a committed tree.
    }
  }
}

const projectRows = [...rows.entries()].filter(([name]) => name !== 'Generated');
const projectTotal = projectRows.reduce((sum, [, row]) => sum + row.total, 0);
const projectNonBlank = projectRows.reduce((sum, [, row]) => sum + row.nonBlank, 0);
const handWritten = projectRows.filter(([name]) => name !== 'Documentation').reduce((sum, [, row]) => sum + row.nonBlank, 0);
if (agentLines + humanLines !== projectTotal) throw new Error(`Surviving-line attribution (${agentLines + humanLines}) does not match the project total (${projectTotal}).`);
const lowDays = Math.ceil((handWritten / 40) * 1.5);
const highDays = Math.ceil((handWritten / 20) * 1.5);
const report = { rows: Object.fromEntries(rows), projectTotal, projectNonBlank, grandTotal, grandNonBlank, agentLines, humanLines, estimate: { handWrittenNonBlankLines: handWritten, assumedLinesPerDay: '20-40', complexityMultiplier: 1.5, personDays: [lowDays, highDays] } };

if (process.argv.includes('--format=json')) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write('| Category | Total lines | Non-blank lines |\n|---|---:|---:|\n');
  for (const [name, row] of rows) process.stdout.write(`| ${name} | ${row.total} | ${row.nonBlank} |\n`);
  process.stdout.write(`| **Project total (excludes generated)** | **${projectTotal}** | **${projectNonBlank}** |\n`);
  process.stdout.write(`| **Grand counted total** | **${grandTotal}** | **${grandNonBlank}** |\n\n`);
  process.stdout.write(`Surviving-line attribution: ${agentLines} agent-authored, ${humanLines} other-authored. Rule: Git author exactly \`Claude Fable 5\` counts as agent-authored.\n\n`);
  process.stdout.write(`Human-effort estimate: ${lowDays}-${highDays} person-days. Method: ${handWritten} non-blank hand-written source/test/style lines ÷ 40-20 reviewed lines/day × 1.5 complexity multiplier. Generated files, dependencies, lockfiles, build output, and documentation are excluded from this estimate. This is an estimate, not measured time.\n`);
}
