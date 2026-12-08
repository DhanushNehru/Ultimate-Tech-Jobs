import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getLinkDates, parseGitLogDates, parseReadme } from './build-site.mjs';

const readme = (body) => `# Ultimate Tech Jobs\n\nIntro text.\n\n## Famous job sites\n\n${body}\n`;

test('reads a link with and without a description', () => {
  const { sections } = parseReadme(
    readme('- [Hired](https://hired.com) - Matches engineers with companies\n- [Dice](https://www.dice.com)'),
  );
  assert.deepEqual(sections, [
    {
      title: 'Famous job sites',
      id: 'famous-job-sites',
      items: [
        { name: 'Dice', url: 'https://www.dice.com', note: '' },
        { name: 'Hired', url: 'https://hired.com', note: 'Matches engineers with companies' },
      ],
    },
  ]);
});

test('drops a section with no links', () => {
  const { sections } = parseReadme(
    readme('- [Dice](https://www.dice.com)\n\n## Coming soon\n\nNothing here yet.\n\n## Remote jobs\n\n- [Remotive](https://remotive.com)'),
  );
  assert.deepEqual(
    sections.map((s) => s.id),
    ['famous-job-sites', 'remote-jobs'],
  );
});

test('ignores an entry that is not a link', () => {
  const { sections } = parseReadme(readme('- Ask around at meetups\n- [Dice](https://www.dice.com)\n- [Broken](not-a-url)'));
  assert.deepEqual(
    sections[0].items.map((i) => i.name),
    ['Dice'],
  );
});

test('sorts links ignoring letter case', () => {
  const { sections } = parseReadme(
    readme('- [Zeta](https://zeta.example)\n- [Banana](https://banana.example)\n- [apple](https://apple.example)'),
  );
  assert.deepEqual(
    sections[0].items.map((i) => i.name),
    ['apple', 'Banana', 'Zeta'],
  );
});

test('parseGitLogDates keeps earliest commit date per URL and parseReadme marks only links within 30 days', () => {
  const log = 'COMMIT 2025-01-10T12:00:00+00:00\n+- [Old](https://old.example) - First\nCOMMIT 2026-11-25T10:00:00Z\n+++ b/README.md\n+- [Old](https://old.example) - Edited\n+- [Fresh](https://fresh.example)';
  const addedDates = parseGitLogDates(log);
  assert.deepEqual(addedDates, new Map([['https://old.example', '2025-01-10T12:00:00Z'], ['https://fresh.example', '2026-11-25T10:00:00Z']]));
  const { sections } = parseReadme(readme('- [Old](https://old.example)\n- [Fresh](https://fresh.example)'), { addedDates, now: Date.parse('2026-12-05T00:00:00Z') });
  assert.deepEqual(sections[0].items, [{ name: 'Fresh', url: 'https://fresh.example', note: '', added: '2026-11-25T10:00:00Z' }, { name: 'Old', url: 'https://old.example', note: '' }]);
});

test('getLinkDates reads full git history and returns empty map for shallow or non-git dirs', () => {
  const base = mkdtempSync(join(tmpdir(), 'utj-dates-'));
  const repo = join(base, 'repo');
  const shallow = join(base, 'shallow');
  const git = (cwd, args, date) => execFileSync('git', args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e', ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) }, stdio: 'ignore' });
  try {
    assert.equal(getLinkDates(base).size, 0);
    git(base, ['init', repo]);
    writeFileSync(join(repo, 'README.md'), readme('- [Old](https://old.example)'));
    git(repo, ['add', 'README.md']);
    git(repo, ['commit', '-m', 'init'], '2025-01-01T00:00:00Z');
    writeFileSync(join(repo, 'README.md'), readme('- [Old](https://old.example) - edited\n- [Fresh](https://fresh.example)'));
    git(repo, ['add', 'README.md']);
    git(repo, ['commit', '-m', 'add fresh'], '2026-12-01T12:00:00Z');
    assert.deepEqual(getLinkDates(repo), new Map([['https://old.example', '2025-01-01T00:00:00Z'], ['https://fresh.example', '2026-12-01T12:00:00Z']]));
    git(base, ['clone', '--depth=1', pathToFileURL(repo).href, shallow]);
    assert.equal(getLinkDates(shallow).size, 0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
