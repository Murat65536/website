import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const WALL_DIR = join(process.cwd(), 'src', 'content', 'wall');
const ENTRY_FILE_RE = /^(\d+)\.(?:md|mdx)$/;

mkdirSync(WALL_DIR, { recursive: true });

let maxNumber = 0;
for (const name of readdirSync(WALL_DIR)) {
  const match = ENTRY_FILE_RE.exec(name);
  if (!match) continue;
  const num = Number.parseInt(match[1], 10);
  if (Number.isSafeInteger(num) && num > maxNumber) {
    maxNumber = num;
  }
}

const nextNumber = maxNumber + 1;
const filename = `${String(nextNumber).padStart(6, '0')}.md`;
const filePath = join(WALL_DIR, filename);
const date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const body = process.argv.slice(2).join(' ').trim();

const content = `---\ndate: ${date}\n---\n\n${body ? `${body}\n` : ''}`;
writeFileSync(filePath, content, { encoding: 'utf8', flag: 'wx' });

console.log(`Created wall entry #${nextNumber}: ${relative(process.cwd(), filePath)}`);
