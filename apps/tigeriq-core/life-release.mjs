import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  openSync,
  closeSync,
  unlinkSync,
  statSync
} from 'node:fs';
import path from 'node:path';

const DEFAULT_REPO_DIR = 'D:\\TigerIQ\\State\\life-release-repo';
const DEFAULT_STATE_DIR = 'D:\\TigerIQ\\State';
const DEFAULT_BACKUP_DIR = 'D:\\TigerIQ\\Backups\\LifeReleases';
const DEFAULT_EVIDENCE_DIR = 'D:\\TigerIQ\\Evidence\\life-releases';
const DEFAULT_TEMP_DIR = 'D:\\TigerIQ\\Temp';
const PG_DUMP_EXE = 'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe';
const SHA_RE = /^[a-f0-9]{40}$/;

const ENV_CFG = Object.freeze({
  staging: {
    appDir: 'D:\\TigerIQ\\Apps\\TigerIQLifeStaging',
    secretFile: 'C:\\Users\\wdragons12x\\.tigeriq\\secrets\\tigeriq-life-staging.json',
    taskName: 'TigerIQ Life Staging',
    startScript: 'start-life-staging.cmd',
    port: 8938,
    httpsUrl: 'https://life-staging.tigeriq.io.vn/healthz',
    stateFile: 'life-release-staging.json'
  },
  production: {
    appDir: 'D:\\TigerIQ\\Apps\\TigerIQLife',
    secretFile: 'C:\\Users\\wdragons12x\\.tigeriq\\secrets\\tigeriq-life.json',
    taskName: 'TigerIQ Life Web',
    startScript: 'start-life.cmd',
    port: 8935,
    httpsUrl: 'https://life.tigeriq.io.vn/healthz',
    stateFile: 'life-release-prod.json'
  }
});

export function isAllowedLifePath(filePath) {
  return typeof filePath === 'string' && /^apps\/tigeriq-life\/.+/.test(filePath) && !filePath.includes('..');
}

export function validateLifeReleaseArgs(args = {}) {
  const action = String(args.action || 'status');
  if (!['status', 'stage', 'promote', 'rollback'].includes(action)) {
    return { ok: false, code: 'LIFE_RELEASE_INVALID_ACTION' };
  }
  const env = args.env ? String(args.env) : action === 'promote' ? 'production' : 'staging';
  if (!['staging', 'production'].includes(env)) {
    return { ok: false, code: 'LIFE_RELEASE_INVALID_ENV' };
  }
  if (action === 'stage' && env !== 'staging') {
    return { ok: false, code: 'LIFE_RELEASE_INVALID_ENV' };
  }
  if (action === 'promote' && env !== 'production') {
    return { ok: false, code: 'LIFE_RELEASE_INVALID_ENV' };
  }
  if ((action === 'stage' || action === 'promote') && (!args.ref || !/^[a-zA-Z0-9_./:-]{1,120}$/.test(String(args.ref)))) {
    return { ok: false, code: 'LIFE_RELEASE_INVALID_REF' };
  }
  return { ok: true, action, env, ref: args.ref ? String(args.ref) : undefined };
}

function fail(code, extra = {}) {
  const err = new Error(code);
  err.code = code;
  err.extra = extra;
  return err;
}

function git(repoDir, args, timeout = 30_000) {
  return execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8', timeout }).trim();
}

export async function withReleaseLock(lockPath, fn) {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  let fd = null;
  const start = Date.now();
  while (true) {
    try {
      fd = openSync(lockPath, 'wx');
      writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}`);
      break;
    } catch (err) {
      if (err.code === 'EEXIST') {
        try {
          if (Date.now() - statSync(lockPath).mtimeMs > 180_000) {
            unlinkSync(lockPath);
            continue;
          }
        } catch {}
        if (Date.now() - start > 10_000) throw fail('LIFE_RELEASE_LOCK_BUSY');
        await new Promise((r) => setTimeout(r, 100));
      } else {
        throw err;
      }
    }
  }
  try {
    return await fn();
  } finally {
    if (fd !== null) try { closeSync(fd); } catch {}
    try { unlinkSync(lockPath); } catch {}
  }
}

function readState(stateDir, file) {
  const p = path.join(stateDir, file);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8'));
}

function writeState(stateDir, file, obj) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(path.join(stateDir, file), JSON.stringify(obj, null, 2), 'utf8');
}

function writeReceipt(evidenceDir, receipt) {
  mkdirSync(evidenceDir, { recursive: true });
  const p = path.join(evidenceDir, `${receipt.receiptId}.json`);
  writeFileSync(p, JSON.stringify(receipt, null, 2), 'utf8');
  return p;
}

async function checkHealth(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const text = await r.text();
    return { ok: r.status === 200, status: r.status, body: text.slice(0, 200) };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

function restartLifeTask(taskName, appDir) {
  spawnSync('schtasks', ['/End', '/TN', taskName], { encoding: 'utf8', timeout: 10_000 });
  // Ensure any stray node process running from this specific appDir is stopped cleanly
  const psScript = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*${appDir.replace(/\\/g, '\\\\')}*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  spawnSync('powershell.exe', ['-NoProfile', '-Command', psScript], { encoding: 'utf8', timeout: 10_000 });
  const start = spawnSync('schtasks', ['/Run', '/TN', taskName], { encoding: 'utf8', timeout: 10_000 });
  if (start.status !== 0) throw fail('LIFE_RELEASE_TASK_START_FAILED', { stderr: start.stderr });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2500);
}

function backupCurrentEnv(envName, cfg, prevSha, backupRoot) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(backupRoot, envName, `${stamp}-${(prevSha || 'init').slice(0, 8)}`);
  const appBackup = path.join(dir, 'app');
  mkdirSync(appBackup, { recursive: true });
  if (existsSync(cfg.appDir)) {
    cpSync(cfg.appDir, appBackup, {
      recursive: true,
      filter: (src) => !src.includes('node_modules')
    });
  }
  if (existsSync(cfg.secretFile) && existsSync(PG_DUMP_EXE)) {
    const secrets = JSON.parse(readFileSync(cfg.secretFile, 'utf8'));
    if (secrets.DATABASE_URL) {
      const u = new URL(secrets.DATABASE_URL);
      const dump = spawnSync(
        PG_DUMP_EXE,
        ['-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', u.pathname.replace(/^\//, ''), '-f', path.join(dir, 'db.sql')],
        { encoding: 'utf8', timeout: 30_000, env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password) } }
      );
      if (dump.status !== 0) throw fail('LIFE_RELEASE_BACKUP_DB_FAILED');
    }
  }
  return dir;
}

function restoreFromBackup(cfg, backupDir) {
  const appBackup = path.join(backupDir, 'app');
  if (!existsSync(appBackup)) throw fail('LIFE_RELEASE_BACKUP_MISSING');
  spawnSync('schtasks', ['/End', '/TN', cfg.taskName], { encoding: 'utf8', timeout: 10_000 });
  const psScript = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*${cfg.appDir.replace(/\\/g, '\\\\')}*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  spawnSync('powershell.exe', ['-NoProfile', '-Command', psScript], { encoding: 'utf8', timeout: 10_000 });

  cpSync(appBackup, cfg.appDir, { recursive: true, force: true });
  const npm = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm', 'ci', '--omit=dev'], { cwd: cfg.appDir, encoding: 'utf8', timeout: 60_000 });
  if (npm.status !== 0) throw fail('LIFE_RELEASE_RESTORE_NPM_FAILED');
  restartLifeTask(cfg.taskName, cfg.appDir);
}

function resolveRefToSha(repoDir, ref) {
  git(repoDir, ['fetch', 'origin', '--prune'], 30_000);
  const prMatch = ref.match(/^pr\/(\d+)$/i);
  if (prMatch) {
    const localRef = `refs/remotes/origin/pr-${prMatch[1]}`;
    git(repoDir, ['fetch', 'origin', `pull/${prMatch[1]}/head:${localRef}`], 30_000);
    return git(repoDir, ['rev-parse', localRef]);
  }
  if (SHA_RE.test(ref)) {
    git(repoDir, ['cat-file', '-e', `${ref}^{commit}`]);
    return ref;
  }
  return git(repoDir, ['rev-parse', `origin/${ref}`]);
}

export async function executeLifeRelease(args = {}, opts = {}) {
  const v = validateLifeReleaseArgs(args);
  if (!v.ok) return { ok: false, reason: v.code };

  const repoDir = opts.repoDir || DEFAULT_REPO_DIR;
  const stateDir = opts.stateDir || DEFAULT_STATE_DIR;
  const backupRoot = opts.backupRoot || DEFAULT_BACKUP_DIR;
  const evidenceDir = opts.evidenceDir || DEFAULT_EVIDENCE_DIR;
  const tempRoot = opts.tempRoot || DEFAULT_TEMP_DIR;
  const receiptId = `LIFE-REL-${Date.now()}-${randomUUID().slice(0, 8)}`;

  if (v.action === 'status') {
    const stagingState = readState(stateDir, ENV_CFG.staging.stateFile);
    const prodState = readState(stateDir, ENV_CFG.production.stateFile);
    const [stagingHealth, prodHealth] = await Promise.all([
      checkHealth(ENV_CFG.staging.httpsUrl),
      checkHealth(ENV_CFG.production.httpsUrl)
    ]);
    return {
      ok: true,
      action: 'status',
      staging: { state: stagingState, health: stagingHealth },
      production: { state: prodState, health: prodHealth }
    };
  }

  return await withReleaseLock(path.join(stateDir, 'life-release.lock'), async () => {
    const cfg = ENV_CFG[v.env];
    const currentState = readState(stateDir, cfg.stateFile);

    if (v.action === 'rollback') {
      if (!currentState?.backupDir || !currentState?.previousSha) {
        return { ok: false, action: 'rollback', env: v.env, reason: 'LIFE_RELEASE_NO_ROLLBACK_TARGET' };
      }
      restoreFromBackup(cfg, currentState.backupDir);
      const loopback = await checkHealth(`http://127.0.0.1:${cfg.port}/healthz`);
      const https = await checkHealth(cfg.httpsUrl);
      if (!loopback.ok || !https.ok) {
        return { ok: false, action: 'rollback', env: v.env, reason: 'LIFE_RELEASE_ROLLBACK_HEALTH_FAILED', loopback, https };
      }
      const nextState = {
        env: v.env,
        currentSha: currentState.previousSha,
        previousSha: currentState.currentSha,
        backupDir: currentState.backupDir,
        updatedAt: new Date().toISOString(),
        receiptId
      };
      writeState(stateDir, cfg.stateFile, nextState);
      const receipt = { receiptId, action: 'rollback', env: v.env, restoredSha: nextState.currentSha, loopback, https, at: nextState.updatedAt };
      const receiptPath = writeReceipt(evidenceDir, receipt);
      return { ok: true, ...receipt, receiptPath };
    }

    // stage or promote
    const targetSha = resolveRefToSha(repoDir, v.ref);
    const prodState = readState(stateDir, ENV_CFG.production.stateFile);
    const baselineSha = prodState?.currentSha;
    if (!baselineSha || !SHA_RE.test(baselineSha)) {
      return { ok: false, action: v.action, reason: 'LIFE_RELEASE_BASELINE_MISSING' };
    }

    if (v.action === 'promote') {
      // Must be on origin/main and must have already passed staging
      try {
        git(repoDir, ['merge-base', '--is-ancestor', targetSha, 'origin/main']);
      } catch {
        return { ok: false, action: 'promote', reason: 'LIFE_RELEASE_MAIN_REQUIRED', targetSha };
      }
      const stagingState = readState(stateDir, ENV_CFG.staging.stateFile);
      if (stagingState?.currentSha !== targetSha) {
        return { ok: false, action: 'promote', reason: 'LIFE_RELEASE_STAGE_REQUIRED_FIRST', targetSha, stagedSha: stagingState?.currentSha || null };
      }
    }

    const diffRaw = git(repoDir, ['diff', '--name-only', `${baselineSha}...${targetSha}`]);
    const changedFiles = diffRaw ? diffRaw.split(/\r?\n/).filter(Boolean) : [];
    const disallowed = changedFiles.filter((f) => !isAllowedLifePath(f));
    if (changedFiles.length === 0 && targetSha !== baselineSha) {
      return { ok: false, action: v.action, reason: 'LIFE_RELEASE_EMPTY_DIFF', targetSha };
    }
    if (disallowed.length > 0) {
      return { ok: false, action: v.action, reason: 'LIFE_RELEASE_OUT_OF_SCOPE', disallowedFiles: disallowed.slice(0, 20), targetSha };
    }

    // Materialize apps/tigeriq-life from targetSha into isolated temp dir & run npm test
    const checkDir = path.join(tempRoot, `life-check-${targetSha.slice(0, 8)}-${Date.now()}`);
    mkdirSync(checkDir, { recursive: true });
    let testPassed = false;
    try {
      const archive = spawnSync('git', ['-C', repoDir, 'archive', targetSha, 'apps/tigeriq-life'], {
        maxBuffer: 50 * 1024 * 1024
      });
      if (archive.status !== 0) throw fail('LIFE_RELEASE_ARCHIVE_FAILED');
      const tarRes = spawnSync('tar', ['-xf', '-', '-C', checkDir], { input: archive.stdout, encoding: 'utf8' });
      if (tarRes.status !== 0) throw fail('LIFE_RELEASE_EXTRACT_FAILED');

      const appSrc = path.join(checkDir, 'apps', 'tigeriq-life');
      const npmInstall = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm', 'ci'], { cwd: appSrc, encoding: 'utf8', timeout: 60_000 });
      if (npmInstall.status !== 0) {
        return { ok: false, action: v.action, reason: 'LIFE_RELEASE_NPM_INSTALL_FAILED', stderr: npmInstall.stderr?.slice(0, 500) };
      }
      const npmTest = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm', 'test'], { cwd: appSrc, encoding: 'utf8', timeout: 60_000 });
      if (npmTest.status !== 0) {
        return { ok: false, action: v.action, reason: 'LIFE_RELEASE_TESTS_FAILED', output: (npmTest.stdout + '\n' + npmTest.stderr).slice(-800) };
      }
      testPassed = true;

      // Backup current target environment before deploying
      const backupDir = backupCurrentEnv(v.env, cfg, currentState?.currentSha, backupRoot);

      // Deploy while preserving start script & secrets
      spawnSync('schtasks', ['/End', '/TN', cfg.taskName], { encoding: 'utf8', timeout: 10_000 });
      const psScript = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*${cfg.appDir.replace(/\\/g, '\\\\')}*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
      spawnSync('powershell.exe', ['-NoProfile', '-Command', psScript], { encoding: 'utf8', timeout: 10_000 });

      cpSync(appSrc, cfg.appDir, {
        recursive: true,
        force: true,
        filter: (src) => !src.includes('node_modules') && !src.includes(`${path.sep}tests`)
      });
      const prodInstall = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm', 'ci', '--omit=dev'], { cwd: cfg.appDir, encoding: 'utf8', timeout: 60_000 });
      if (prodInstall.status !== 0) {
        restoreFromBackup(cfg, backupDir);
        return { ok: false, action: v.action, env: v.env, reason: 'LIFE_RELEASE_DEPLOY_NPM_FAILED_ROLLED_BACK' };
      }
      try {
        restartLifeTask(cfg.taskName, cfg.appDir);
      } catch (err) {
        restoreFromBackup(cfg, backupDir);
        return { ok: false, action: v.action, env: v.env, reason: err?.code || 'LIFE_RELEASE_TASK_START_FAILED_ROLLED_BACK' };
      }

      const loopback = await checkHealth(`http://127.0.0.1:${cfg.port}/healthz`);
      const https = await checkHealth(cfg.httpsUrl);
      if (!loopback.ok || !https.ok) {
        restoreFromBackup(cfg, backupDir);
        return { ok: false, action: v.action, env: v.env, reason: 'LIFE_RELEASE_HEALTH_FAILED_ROLLED_BACK', loopback, https };
      }

      const nextState = {
        env: v.env,
        currentSha: targetSha,
        previousSha: currentState?.currentSha || baselineSha,
        backupDir,
        updatedAt: new Date().toISOString(),
        receiptId
      };
      writeState(stateDir, cfg.stateFile, nextState);
      const receipt = {
        receiptId,
        action: v.action,
        env: v.env,
        targetSha,
        previousSha: nextState.previousSha,
        changedFiles,
        testPassed,
        backupDir,
        loopback,
        https,
        at: nextState.updatedAt
      };
      const receiptPath = writeReceipt(evidenceDir, receipt);
      return { ok: true, ...receipt, receiptPath };
    } finally {
      rmSync(checkDir, { recursive: true, force: true });
    }
  });
}
