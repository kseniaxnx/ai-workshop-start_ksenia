// The decisions in spec/analysis.md and spec/cli.md, checked on what the real command prints for
// ./fixture and for a small GitHub repository answered in tests/helpers.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { run } from '../src/commands.ts';
import { openGitHub, parseGitHubUrl } from '../src/core/github.ts';
import { parseSkill } from '../src/core/parse.ts';
import { replay } from '../src/core/replay.ts';
import { atlas, CLI, EXAMPLE_COMMIT, FIXTURE } from './helpers.ts';

const fixture = await atlas(['scan', FIXTURE]);
const example = await atlas(['scan', 'github.com/JetBrains/example']);

test('a GitHub tree URL identifies the repository and requested ref', () => {
  assert.deepEqual(
    parseGitHubUrl('https://github.com/JetBrains/MPS/tree/cc7aeff5da53509d3f3f0dadadcbcdf455f04e16'),
    { owner: 'JetBrains', repo: 'MPS', ref: 'cc7aeff5da53509d3f3f0dadadcbcdf455f04e16' },
  );
});

test('scan command uses the ref in a GitHub tree URL, even with a token', async () => {
  const ref = 'cc7aeff5da53509d3f3f0dadadcbcdf455f04e16';
  const treeSha = 'tree-at-requested-ref';
  const link = `https://github.com/JetBrains/MPS/tree/${ref}`;
  const fetch = replay({
    'https://api.github.com/repos/JetBrains/MPS': {
      status: 200,
      body: { full_name: 'JetBrains/MPS', default_branch: 'main' },
    },
    [`https://api.github.com/repos/JetBrains/MPS/commits/${ref}`]: {
      status: 200,
      body: { sha: ref, commit: { tree: { sha: treeSha } } },
    },
    [`https://api.github.com/repos/JetBrains/MPS/git/trees/${treeSha}?recursive=1`]: {
      status: 200,
      body: { truncated: false, tree: [{ path: '.agents/skills/example/SKILL.md', mode: '100644', type: 'blob', sha: 'file-sha' }] },
    },
    [`https://raw.githubusercontent.com/JetBrains/MPS/${ref}/.agents/skills/example/SKILL.md`]: {
      status: 200,
      body: '---\nname: example\ndescription: A skill at the requested revision.\n---\n',
    },
  });
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await run(['scan', link], {
    open: (input) => openGitHub(input, { fetch, token: 'test-token' }),
    print: (text) => stdout.push(text),
    error: (text) => stderr.push(text),
  });

  assert.equal(code, 0, stderr.join('\n'));
  assert.deepEqual(stdout, [
    'JetBrains/MPS · 1 skill',
    'example — A skill at the requested revision.',
    `  https://github.com/JetBrains/MPS/blob/${ref}/.agents/skills/example/SKILL.md`,
  ]);
  assert.deepEqual(stderr, []);
});

test('malformed front matter → the directory name, no description and a warning', () => {
  const parsed = parseSkill(readFileSync(join(FIXTURE, '.agents/skills/release-checklist/SKILL.md'), 'utf8'));
  assert.equal(parsed.name, undefined);
  assert.equal(parsed.description, '');
  assert.equal(
    parsed.warning,
    'malformed front matter: Nested mappings are not allowed in compact mappings at line 3, column 14; using the directory name',
  );
});

test('scan prints the repository, then each skill with its first sentence and pinned link', () => {
  assert.equal(example.code, 0, example.stderr);
  assert.equal(
    example.stdout,
    [
      'JetBrains/example · 1 skill',
      'commits — Write commit messages the way this repository does.',
      `  https://github.com/JetBrains/example/blob/${EXAMPLE_COMMIT}/.claude/skills/commits/SKILL.md`,
    ].join('\n'),
  );
});

test('./fixture: only agent skills, identical copies grouped, sorted by name, malformed one warned', () => {
  const root = pathToFileURL(FIXTURE).href;
  assert.equal(fixture.code, 0);
  assert.equal(
    fixture.stdout,
    [
      'fixture · 4 skills',
      'code-style — Alternative style guidance for the test fixture.',
      `  ${root}/.agents/skills/code-style/SKILL.md`,
      "code-style — Follow the project's code style.",
      `  ${root}/.github/skills/code-style/SKILL.md`,
      'commits — Write commit messages the way this repository does.',
      `  ${root}/.agents/skills/commits/SKILL.md`,
      `  also in .claude/skills/commits/SKILL.md`,
      'release-checklist',
      `  ${root}/.agents/skills/release-checklist/SKILL.md`,
    ].join('\n'),
  );
  assert.match(fixture.stderr, /^warning: \.agents\/skills\/release-checklist\/SKILL\.md: malformed front matter: /);
});

test('normalized copies, path ordering, front matter names, and skill directory depth', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'skill-atlas-edge-cases-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (relative: string, content: string) => {
    const file = join(root, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const shared = '---\nname: normalized-copy\ndescription: Equivalent copies are grouped.\n---\n# Shared skill\n';
  put('.agents/skills/normalized-copy/SKILL.md', shared.replace(/\n/g, '\r\n'));
  put('.claude/skills/normalized-copy/SKILL.md', shared);
  put('.github/skills/normalized-copy/SKILL.md', `${shared}\n\n`);
  put('.agents/skills/folder-name/SKILL.md', '---\nname: metadata-name\ndescription: Metadata overrides the folder.\n---\n');
  put('.agents/skills/SKILL.md', '---\nname: root-file\n---\n');
  put('.agents/skills/parent/child/SKILL.md', '---\nname: nested-file\n---\n');

  const result = await atlas(['scan', root]);
  const url = pathToFileURL(root).href;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(
    result.stdout,
    [
      `${basename(root)} · 2 skills`,
      'metadata-name — Metadata overrides the folder.',
      `  ${url}/.agents/skills/folder-name/SKILL.md`,
      'normalized-copy — Equivalent copies are grouped.',
      `  ${url}/.agents/skills/normalized-copy/SKILL.md`,
      '  also in .claude/skills/normalized-copy/SKILL.md, .github/skills/normalized-copy/SKILL.md',
    ].join('\n'),
  );
});

test('the CLI prints the result at once and stores nothing', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'skill-atlas-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const scanned = spawnSync(process.execPath, [CLI, 'scan', FIXTURE], { cwd, encoding: 'utf8' });
  assert.equal(scanned.status, 0, scanned.stderr);
  assert.equal(scanned.stdout, `${fixture.stdout}\n`);
  assert.deepEqual(readdirSync(cwd), []);
});

test('unreachable repository → a clear message, exit code 1', async () => {
  const missing = spawnSync(process.execPath, [CLI, 'scan', join(FIXTURE, 'no-such-directory')], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^Not a GitHub URL or a readable directory: .*no-such-directory\n$/);

  // What GitHub answers for a repository that does not exist.
  const notFound = replay({ 'https://api.github.com/repos/JetBrains/no-such-repository': { status: 404, body: { message: 'Not Found' } } });
  await assert.rejects(openGitHub('https://github.com/JetBrains/no-such-repository', { fetch: notFound }), {
    message: 'Repository not found: https://github.com/JetBrains/no-such-repository',
  });

  const offline = await atlas(['scan', 'https://github.com/JetBrains/not-answered']);
  assert.equal(offline.code, 1);
  assert.match(offline.stderr, /^Cannot reach GitHub: not recorded: https:\/\/api\.github\.com\/repos\/JetBrains\/not-answered$/);
});

test('rate limit → a message that asks for GITHUB_TOKEN', async () => {
  const limited = replay({
    'https://api.github.com/repos/JetBrains/MPS': {
      status: 403,
      body: { message: 'API rate limit exceeded for 192.0.2.1. (But here is the good news: ...)' },
    },
  });
  await assert.rejects(openGitHub('https://github.com/JetBrains/MPS', { fetch: limited }), {
    message: 'GitHub rate limit reached; set GITHUB_TOKEN',
  });
});
