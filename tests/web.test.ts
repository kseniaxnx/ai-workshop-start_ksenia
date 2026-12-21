import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { createWebServer } from '../src/web.ts';
import type { Fetch } from '../src/core/github.ts';
import { replay, type Recording } from '../src/core/replay.ts';

const COMMIT = '5ab6270ab772d113e8ad52ebfcaa0109c522ae00';
const SKILL_PATH = '.claude/skills/commits/SKILL.md';
const ANALYSIS_PATH = '.agents/skills/analysis/SKILL.md';
const SKILL_CONTENT = '---\nname: commits\ndescription: Write commit messages the way this repository does.\n---\n# Commits\n\nUse this format.\n';
const ANALYSIS_CONTENT = '---\nname: analysis\ndescription: Analyze changes carefully.\n---\n# Analysis\n';

type ScanPayload = {
  repository: { id: string };
  skills: { id: string; name: string; path: string; description: string }[];
  warnings: string[];
  documents: Record<string, string>;
};
type ErrorPayload = { error: string };

test('serves the repository form and initial reader prompt', async () => {
  await withServer(replay(exampleRecording()), async (url) => {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    const html = await response.text();
    assert.match(html, /Skill Atlas/);
    assert.match(html, /owner\/repo or a GitHub link/);
    assert.match(html, /Scan/);
    assert.match(html, /Select a skill to read its SKILL\.md/);
  });
});

test('scans owner/repo and GitHub URLs and returns skill metadata with its Markdown', async () => {
  await withServer(replay(exampleRecording()), async (url) => {
    for (const repository of ['JetBrains/example', 'https://github.com/JetBrains/example']) {
      const response = await scanRequest(url, repository);
      assert.equal(response.status, 200);
      const result = await response.json() as ScanPayload;
      assert.equal(result.repository.id, 'JetBrains/example');
      assert.deepEqual(result.skills.map((skill) => skill.name), ['analysis', 'commits']);
      assert.equal(result.documents[result.skills[0].id], ANALYSIS_CONTENT);
      assert.equal(result.documents[result.skills[1].id], SKILL_CONTENT);
      assert.deepEqual(result.warnings, []);
    }
  });
});

test('returns an empty skill list for repositories without skills', async () => {
  await withServer(replay(exampleRecording([])), async (url) => {
    const response = await scanRequest(url, 'JetBrains/example');
    assert.equal(response.status, 200);
    const result = await response.json() as ScanPayload;
    assert.deepEqual(result.skills, []);
    assert.deepEqual(result.documents, {});
  });
});

test('keeps scanning malformed skills and returns their warning', async () => {
  const content = '---\nname: [malformed\n---\nBody\n';
  await withServer(replay(exampleRecording([SKILL_PATH], content)), async (url) => {
    const response = await scanRequest(url, 'JetBrains/example');
    assert.equal(response.status, 200);
    const result = await response.json() as ScanPayload;
    assert.equal(result.skills[0].name, 'commits');
    assert.equal(result.documents[result.skills[0].id], content);
    assert.match(result.warnings[0], /malformed front matter/);
  });
});

test('reports invalid requests and unreachable repositories clearly', async () => {
  await withServer(replay({
    'https://api.github.com/repos/JetBrains/missing': {
      status: 404,
      body: { message: 'Not Found' },
    },
  }), async (url) => {
    const malformed = await fetch(`${url}/api/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    assert.equal(malformed.status, 400);
    assert.match((await malformed.json() as ErrorPayload).error, /valid JSON/);

    const invalid = await scanRequest(url, 'not a repository');
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json() as ErrorPayload).error, /GitHub repository/);

    const missing = await scanRequest(url, 'JetBrains/missing');
    assert.equal(missing.status, 502);
    assert.match((await missing.json() as ErrorPayload).error, /Repository not found/);
  });
});

test('browser submission renders skills and shows selected Markdown as plain text', async () => {
  await withServer(replay(exampleRecording()), async (url) => {
    const html = await (await fetch(url)).text();
    const script = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/i.exec(html)?.[1];
    assert.ok(script, 'the page includes its browser application');

    const elements = new Map<string, FakeElement>();
    for (const id of [
      'repository', 'scan-form', 'scan-button', 'status', 'repository-name', 'skill-count',
      'warnings', 'error', 'skills', 'reader-empty', 'skill-reader', 'skill-name',
      'skill-path', 'skill-markdown',
    ]) elements.set(id, new FakeElement());

    let submittedUrl = '';
    let requestCount = 0;
    const document = {
      getElementById: (id: string) => elements.get(id) ?? null,
      createElement: () => new FakeElement(),
    };
    runInNewContext(script, {
      document,
      fetch: async (input: string) => {
        submittedUrl = input;
        requestCount++;
        if (requestCount === 1) return {
          ok: true,
          json: async () => ({
            repository: { id: 'JetBrains/example' },
            skills: [{ id: 'JetBrains/example:.claude/skills/commits/SKILL.md', name: 'commits', path: SKILL_PATH, description: 'Write commit messages the way this repository does.' }],
            warnings: [],
            documents: { 'JetBrains/example:.claude/skills/commits/SKILL.md': SKILL_CONTENT },
          }),
        };
        if (requestCount === 2) return {
          ok: true,
          json: async () => ({
            repository: { id: 'JetBrains/example' },
            skills: [],
            warnings: ['SKILL.md has malformed front matter.'],
            documents: {},
          }),
        };
        return { ok: false, json: async () => ({ error: 'Repository not found.' }) };
      },
    });

    elements.get('repository')!.value = 'JetBrains/example';
    let prevented = false;
    await elements.get('scan-form')!.listeners.get('submit')!({ preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(submittedUrl, '/api/scan');
    assert.equal(elements.get('repository-name')!.textContent, 'JetBrains/example');
    assert.equal(elements.get('skills')!.children.length, 1);

    elements.get('skills')!.children[0].click();
    assert.equal(elements.get('skill-name')!.textContent, 'commits');
    assert.equal(elements.get('skill-path')!.textContent, SKILL_PATH);
    assert.equal(elements.get('skill-markdown')!.textContent, SKILL_CONTENT);

    await elements.get('scan-form')!.listeners.get('submit')!({ preventDefault: () => {} });
    assert.equal(elements.get('skill-count')!.textContent, '0 skills');
    assert.equal(elements.get('skills')!.children[0].textContent, 'No skills found in this repository.');
    assert.match(elements.get('warnings')!.textContent, /malformed front matter/);
    assert.equal(elements.get('reader-empty')!.hidden, false);

    await elements.get('scan-form')!.listeners.get('submit')!({ preventDefault: () => {} });
    assert.equal(elements.get('error')!.textContent, 'Repository not found.');
  });
});

function exampleRecording(paths = [SKILL_PATH, ANALYSIS_PATH], content?: string): Recording {
  const recording: Recording = {
    'https://api.github.com/repos/JetBrains/example': {
      status: 200,
      body: { full_name: 'JetBrains/example', default_branch: 'main' },
    },
    [`https://api.github.com/repos/JetBrains/example/commits/main`]: {
      status: 200,
      body: { sha: COMMIT },
    },
    'https://api.github.com/search/code?q=filename:SKILL.md+repo:JetBrains/example&per_page=100&page=1': {
      status: 200,
      body: { total_count: paths.length, items: paths.map((path) => ({ path })) },
    },
  };
  for (const path of paths) {
    recording[`https://raw.githubusercontent.com/JetBrains/example/${COMMIT}/${path}`] = {
      status: 200,
      body: content ?? (path === ANALYSIS_PATH ? ANALYSIS_CONTENT : SKILL_CONTENT),
    };
  }
  return recording;
}

async function withServer(fetcher: Fetch, action: (url: string) => Promise<void>) {
  const server = createWebServer({ fetch: fetcher, token: 'test-token' });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    await action(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

async function scanRequest(url: string, repository: string) {
  return fetch(`${url}/api/scan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ repository }),
  });
}

class FakeElement {
  listeners = new Map<string, (event: { preventDefault?: () => void }) => unknown>();
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  textContent = '';
  value = '';
  disabled = false;
  hidden = false;
  type = '';
  className = '';
  private readonly classes = new Set<string>();
  classList = {
    add: (...names: string[]) => names.forEach((name) => this.classes.add(name)),
    toggle: (name: string, force?: boolean) => {
      if (force ?? !this.classes.has(name)) this.classes.add(name);
      else this.classes.delete(name);
    },
  };

  addEventListener(name: string, listener: (event: { preventDefault?: () => void }) => unknown) {
    this.listeners.set(name, listener);
  }

  append(...children: FakeElement[]) {
    this.children.push(...children);
  }

  replaceChildren(...children: FakeElement[]) {
    this.children = children;
    this.textContent = '';
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  click() {
    this.listeners.get('click')?.({});
  }
}