// Checks the repository's own copy against the house style in CONTRIBUTING.md: no em or en dashes, no hype
// words, never "compliant", and no claims to be the first of anything.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && /\.(md|ya?ml|ts|mts|mjs|js|html|css|json|txt|csv|svg)$/.test(f))
  // Third-party licence texts are quoted as written.
  .filter((f) => f !== 'package-lock.json' && f !== 'scripts/lint-copy.mjs' && !/^site\/fonts\/OFL/.test(f));

const HYPE = [
  'clear', 'clearly', 'seamless', 'seamlessly', 'leverage', 'leverages', 'leveraging', 'robust', 'ensure', 'ensures', 'ensuring',
  'compliant', 'delve', 'unlock', 'unlocks', 'elevate', 'empower', 'empowers', 'cutting-edge', 'game-changer', 'game-changing',
  'game changer', 'revolutionary', 'supercharge', 'effortless', 'world-class', 'best-in-class', 'streamline', 'next-generation',
  'blazing', 'magic', 'magical',
];
const hypeRe = new RegExp(`\\b(${HYPE.join('|')})\\b`, 'i');
const firstClaim = /\b(?:the|our|world's|industry's) first (?:tool|planner|app|product|of its kind)\b|\bfirst[- ]ever\b/i;
// Code that happens to use the word: Map.clear(), CSS "clear: both", clearTimeout and friends.
const code = (line) => line.replace(/\.clear\(\)|\bclear:\s*both\b|clear(?:Timeout|Interval)\b/g, '');
// Tests quote the words they look for.
const prose = (f) => !f.startsWith('tests/');

const problems = [];
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    if (/[–—]/.test(line)) problems.push(`${at} has an em or en dash`);
    if (!prose(file)) return;
    const m = code(line).match(hypeRe);
    if (m) problems.push(`${at} uses the word "${m[1]}"`);
    if (firstClaim.test(line)) problems.push(`${at} claims to be first`);
  });
}

if (problems.length) {
  console.error(`Copy check failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Copy check passed on ${files.length} files.`);
