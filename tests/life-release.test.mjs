import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  executeLifeRelease,
  validateLifeReleaseArgs,
  withReleaseLock
} from '../apps/tigeriq-core/life-release.mjs';

test('validateLifeReleaseArgs enforces action/env pairing and valid ref for standalone repo', () => {
  assert.equal(validateLifeReleaseArgs({ action: 'status' }).ok, true);
  assert.deepEqual(validateLifeReleaseArgs({ action: 'deploy' }), { ok: true, action: 'deploy', env: 'production', ref: 'main' });
  assert.equal(validateLifeReleaseArgs({ action: 'stage', ref: 'pr/12' }).ok, true);
  assert.equal(validateLifeReleaseArgs({ action: 'stage', env: 'production', ref: 'pr/12' }).code, 'LIFE_RELEASE_INVALID_ENV');
  assert.equal(validateLifeReleaseArgs({ action: 'deploy', env: 'staging', ref: 'main' }).code, 'LIFE_RELEASE_INVALID_ENV');
  assert.equal(validateLifeReleaseArgs({ action: 'stage' }).code, 'LIFE_RELEASE_INVALID_REF');
  assert.equal(validateLifeReleaseArgs({ action: 'deploy', ref: 'bad ref; rm -rf' }).code, 'LIFE_RELEASE_INVALID_REF');
  assert.equal(validateLifeReleaseArgs({ action: 'delete' }).code, 'LIFE_RELEASE_INVALID_ACTION');
});

test('withReleaseLock holds lock across async await boundaries', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'life-lock-'));
  const lockPath = path.join(tmp, 'life.lock');
  let existedDuringAwait = false;
  await withReleaseLock(lockPath, async () => {
    await new Promise((r) => setTimeout(r, 40));
    existedDuringAwait = fs.existsSync(lockPath);
  });
  assert.equal(existedDuringAwait, true);
  assert.equal(fs.existsSync(lockPath), false);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('executeLifeRelease enforces main-only deploy, valid repo structure, and rollback guard', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'life-rel-test-'));
  const repoDir = path.join(tmp, 'repo');
  const stateDir = path.join(tmp, 'state');
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const git = (args) => execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8' }).trim();
  git(['init', '-b', 'main']);
  git(['config', 'user.email', 'test@tigeriq.io.vn']);
  git(['config', 'user.name', 'Tester']);

  fs.writeFileSync(path.join(repoDir, 'README.md'), 'init');
  git(['add', '.']);
  git(['commit', '-m', 'main without package.json']);
  const badStructSha = git(['rev-parse', 'HEAD']);

  git(['checkout', '-b', 'feat-branch']);
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'package.json'), '{}');
  fs.writeFileSync(path.join(repoDir, 'src', 'server.mjs'), '');
  git(['add', '.']);
  git(['commit', '-m', 'unmerged branch']);
  const branchSha = git(['rev-parse', 'HEAD']);

  git(['checkout', 'main']);
  git(['remote', 'add', 'origin', repoDir]);
  git(['fetch', 'origin']);

  fs.writeFileSync(
    path.join(stateDir, 'life-release-prod.json'),
    JSON.stringify({ env: 'production', currentSha: badStructSha })
  );

  // 1. Deploy rejected if commit not on origin/main
  const resMain = await executeLifeRelease(
    { action: 'deploy', ref: branchSha },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resMain.ok, false);
  assert.equal(resMain.reason, 'LIFE_RELEASE_MAIN_REQUIRED');

  // 2. Deploy rejected if repo root missing package.json or src/server.mjs
  const resStruct = await executeLifeRelease(
    { action: 'deploy', ref: badStructSha },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resStruct.ok, false);
  assert.equal(resStruct.reason, 'LIFE_RELEASE_INVALID_REPO_STRUCTURE');

  // 3. Rollback rejected when no previous backup exists
  const resRollback = await executeLifeRelease(
    { action: 'rollback', env: 'production' },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resRollback.ok, false);
  assert.equal(resRollback.reason, 'LIFE_RELEASE_NO_ROLLBACK_TARGET');

  fs.rmSync(tmp, { recursive: true, force: true });
});
