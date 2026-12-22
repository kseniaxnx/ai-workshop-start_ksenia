import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CLI } from './helpers.ts';

const reference = JSON.parse(
  readFileSync(new URL('./references/jetbrains-mps-cc7aeff5da53509d3f3f0dadadcbcdf455f04e16.json', import.meta.url), 'utf8'),
) as { repository: string; commit: string; skillCount: number; paths: string[] };

test('real CLI scan of the MPS commit URL matches the recorded skill reference', { timeout: 180_000 }, () => {
  const link = `https://github.com/${reference.repository}/tree/${reference.commit}`;
  const result = spawnSync(process.execPath, [CLI, 'scan', link], { encoding: 'utf8', timeout: 150_000 });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`^${reference.repository} · ${reference.skillCount} skills\\n`));

  const prefix = `https://github.com/${reference.repository}/blob/${reference.commit}/`;
  const paths = result.stdout.split(/\r?\n/).flatMap((line) => {
    if (line.startsWith(`  ${prefix}`)) return [line.slice(prefix.length + 2)];
    if (line.startsWith('  also in ')) return line.slice('  also in '.length).split(', ');
    return [];
  });
  assert.deepEqual(paths.sort(), [...reference.paths].sort());
});