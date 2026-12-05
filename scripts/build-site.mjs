// Builds site/data.json from README.md. The README stays the single source of truth.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LINK_RE = /^- \[(.+?)\]\((https?:\/\/[^)\s]+)\)(?:\s+-\s+(.*))?\s*$/;
const NEW_MS = 30 * 864e5;
const isoUtc = (s) => { const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 19) + 'Z' : null; };

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function parseGitLogDates(logText) {
  const dates = new Map();
  let currentDate = null;
  for (const line of logText.split(/\r?\n/)) {
    const c = line.match(/^COMMIT (\d{4}-\d{2}-\d{2}T\S+)$/);
    if (c) { currentDate = isoUtc(c[1]); continue; }
    if (!currentDate || !line.startsWith('+')) continue;
    const m = line.slice(1).match(LINK_RE);
    if (m && !dates.has(m[2])) dates.set(m[2], currentDate);
  }
  return dates;
}

export function getLinkDates(dir = root) {
  const opts = { cwd: dir, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] };
  try {
    if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], opts).trim() === 'true') return new Map();
    return parseGitLogDates(execFileSync('git', ['log', '--first-parent', '-m', '--reverse', '--format=COMMIT %cI', '-p', '--unified=0', '--', 'README.md'], opts));
  } catch {
    return new Map();
  }
}

export function parseReadme(text, { addedDates, now = Date.now() } = {}) {
  const lines = text.split(/\r?\n/);

  const start = lines.findIndex((l) => /^## Famous job sites/i.test(l));
  if (start === -1) throw new Error('Could not find the first resource section in README.md');

  const sections = [];
  let current = null;

  for (const line of lines.slice(start)) {
    const h = line.match(/^## (.+?)\s*$/);
    if (h) {
      current = { title: h[1], id: slug(h[1]), items: [] };
      sections.push(current);
      continue;
    }
    const m = line.match(LINK_RE);
    if (m && current) {
      const item = { name: m[1].trim(), url: m[2], note: (m[3] || '').trim() };
      const added = addedDates && isoUtc(addedDates.get(item.url));
      if (added && now - Date.parse(added) <= NEW_MS) item.added = added;
      current.items.push(item);
    }
  }

  const out = sections.filter((s) => s.items.length);
  for (const s of out) s.items.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  return { sections: out };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const { sections: out } = parseReadme(readFileSync(join(root, 'README.md'), 'utf8'), { addedDates: getLinkDates(root) });
  writeFileSync(join(root, 'site', 'data.json'), JSON.stringify({ sections: out }, null, 1) + '\n');
  console.log(`${out.length} sections, ${out.reduce((n, s) => n + s.items.length, 0)} links`);
}
