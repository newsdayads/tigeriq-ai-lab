import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  executeLifeRelease,
  isAllowedLifePath,
  validateLifeReleaseArgs,
  withReleaseLock
} from '../apps/tigeriq-core/life-release.mjs';

test('isAllowedLifePath only permits files under apps/tigeriq-life/', () => {
  assert.equal(isAllowedLifePath('apps/tigeriq-life/src/server.mjs'), true);
  assert.equal(isAllowedLifePath('apps/tigeriq-life/public/app.js'), true);
  assert.equal(isAllowedLifePath('apps/tigeriq-core/pc-operator-mcp.mjs'), false);
  assert.equal(isAllowedLifePath('apps/tigeriq-life/../tigeriq-core/x.mjs'), false);
  assert.equal(isAllowedLifePath('.github/workflows/ci.yml'), false);
});

test('validateLifeReleaseArgs enforces action/env pairing and valid ref', () => {
  assert.equal(validateLifeReleaseArgs({ action: 'status' }).ok, true);
  assert.equal(validateLifeReleaseArgs({ action: 'stage', ref: 'pr/5995' }).ok, true);
  assert.equal(validateLifeReleaseArgs({ action: 'stage', env: 'production', ref: 'pr/5995' }).code, 'LIFE_RELEASE_INVALID_ENV');
  assert.equal(validateLifeReleaseArgs({ action: 'promote', env: 'staging', ref: 'main' }).code, 'LIFE_RELEASE_INVALID_ENV');
  assert.equal(validateLifeReleaseArgs({ action: 'stage' }).code, 'LIFE_RELEASE_INVALID_REF');
  assert.equal(validateLifeReleaseArgs({ action: 'stage', ref: 'bad ref; rm -rf' }).code, 'LIFE_RELEASE_INVALID_REF');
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

test('executeLifeRelease enforces scope, main-only promote, stage-first, and rollback check', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'life-rel-test-'));
  const repoDir = path.join(tmp, 'repo');
  const stateDir = path.join(tmp, 'state');
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const git = (args) => execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8' }).trim();
  git(['init', '-b', 'main']);
  git(['config', 'user.email', 'test@tigeriq.io.vn']);
  git(['config', 'user.name', 'Tester']);

  fs.mkdirSync(path.join(repoDir, 'apps', 'tigeriq-life'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'apps', 'tigeriq-life', 'a.txt'), 'v1');
  git(['add', '.']);
  git(['commit', '-m', 'base']);
  const baseSha = git(['rev-parse', 'HEAD']);

  // Branch commit inside apps/tigeriq-life/ (not on main)
  git(['checkout', '-b', 'feat-life']);
  fs.writeFileSync(path.join(repoDir, 'apps', 'tigeriq-life', 'a.txt'), 'v2');
  git(['add', '.']);
  git(['commit', '-m', 'in-scope branch']);
  const branchSha = git(['rev-parse', 'HEAD']);

  // Out-of-scope commit touching apps/tigeriq-core/
  git(['checkout', 'main']);
  git(['checkout', '-b', 'bad-scope']);
  fs.mkdirSync(path.join(repoDir, 'apps', 'tigeriq-core'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'apps', 'tigeriq-core', 'evil.txt'), 'hack');
  git(['add', '.']);
  git(['commit', '-m', 'out of scope']);
  const badSha = git(['rev-parse', 'HEAD']);

  // Valid main commit
  git(['checkout', 'main']);
  fs.writeFileSync(path.join(repoDir, 'apps', 'tigeriq-life', 'a.txt'), 'v3');
  git(['add', '.']);
  git(['commit', '-m', 'main life update']);
  const mainSha = git(['rev-parse', 'HEAD']);

  git(['remote', 'add', 'origin', repoDir]);
  git(['fetch', 'origin']);

  fs.writeFileSync(
    path.join(stateDir, 'life-release-prod.json'),
    JSON.stringify({ env: 'production', currentSha: baseSha })
  );
  fs.writeFileSync(
    path.join(stateDir, 'life-release-staging.json'),
    JSON.stringify({ env: 'staging', currentSha: baseSha })
  );

  // 1. Out-of-scope rejected
  const resScope = await executeLifeRelease(
    { action: 'stage', ref: badSha },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resScope.ok, false);
  assert.equal(resScope.reason, 'LIFE_RELEASE_OUT_OF_SCOPE');
  assert.deepEqual(resScope.disallowedFiles, ['apps/tigeriq-core/evil.txt']);

  // 2. Promote rejected if not on origin/main
  const resMain = await executeLifeRelease(
    { action: 'promote', ref: branchSha },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resMain.ok, false);
  assert.equal(resMain.reason, 'LIFE_RELEASE_MAIN_REQUIRED');

  // 3. Promote rejected if not staged first
  const resStageFirst = await executeLifeRelease(
    { action: 'promote', ref: mainSha },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resStageFirst.ok, false);
  assert.equal(resStageFirst.reason, 'LIFE_RELEASE_STAGE_REQUIRED_FIRST');

  // 4. Rollback rejected when no previous backup exists
  const resRollback = await executeLifeRelease(
    { action: 'rollback', env: 'staging' },
    { repoDir, stateDir, tempRoot: tmp, backupRoot: path.join(tmp, 'bk'), evidenceDir: path.join(tmp, 'ev') }
  );
  assert.equal(resRollback.ok, false);
  assert.equal(resRollback.reason, 'LIFE_RELEASE_NO_ROLLBACK_TARGET');

  fs.rmSync(tmp, { recursive: true, force: true });
});
