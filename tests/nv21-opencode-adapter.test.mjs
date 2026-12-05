import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNv21SyntheticCanaryRequest,
  executeNv21WithSingleLease,
  NV21_RESOURCE_ID,
  NV21_WORKER_EXPECTED_SHA256,
  runNv21TypedWorker,
  validateNv21TypedRequest,
  windowsPathToWsl,
} from '../apps/tigeriq-coding-lane/nv21-opencode-adapter.mjs';

test('validateNv21TypedRequest accepts valid synthetic request and denies unclassified/sensitive inputs', () => {
  const valid = buildNv21SyntheticCanaryRequest();
  assert.equal(validateNv21TypedRequest(valid).data_class, 'public-or-synthetic');

  assert.throws(() => validateNv21TypedRequest({ ...valid, data_class: 'private' }), /NV21_DATA_CLASS_DENIED/);
  assert.throws(() => validateNv21TypedRequest({ ...valid, prompt: 'use token ghp_1234567890abcdef1234' }), /NV21_SENSITIVE_PROMPT_DENIED/);
  assert.throws(() => validateNv21TypedRequest({ ...valid, files: { '../evil.js': 'x' }, editable: ['../evil.js'] }), /NV21_INVALID_FILE/);
  assert.throws(() => validateNv21TypedRequest({ ...valid, editable: ['missing.js'] }), /NV21_EDITABLE_NOT_IN_FILES/);
});

test('windowsPathToWsl converts Windows paths to /mnt/<drive>', () => {
  assert.equal(windowsPathToWsl('C:\\Temp\\req.json'), '/mnt/c/Temp/req.json');
});

test('runNv21TypedWorker enforces worker sha256, cleanup, and zero-cost receipt', async () => {
  const valid = buildNv21SyntheticCanaryRequest();
  const receipt = await runNv21TypedWorker(valid, {
    execImpl: async (_cmd, args) => {
      if (args.includes('sha256sum')) {
        return { stdout: `${NV21_WORKER_EXPECTED_SHA256}  /home/tigeriq/.local/share/opencode-worker-v1/worker.py\n` };
      }
      return {
        stdout: JSON.stringify({
          job: 'OC-TEST-1',
          model: 'deepseek-v4.1-flash-free',
          status: 'PASS',
          cleanup: 'removed',
          receipt: '/tmp/receipt.json',
          attempts: [{ cost: 0, cost_complete: true }],
        }),
      };
    },
  });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.employeeId, 'NV21');
  assert.equal(receipt.cost, 0);
  assert.equal(receipt.cleanup, 'removed');
  assert.ok(receipt.outputHash);

  await assert.rejects(() => runNv21TypedWorker(valid, {
    execImpl: async () => ({ stdout: '0000000000000000000000000000000000000000000000000000000000000000  worker.py\n' }),
  }), /NV21_WORKER_SHA256_MISMATCH/);

  await assert.rejects(() => runNv21TypedWorker(valid, {
    execImpl: async (_cmd, args) => {
      if (args.includes('sha256sum')) return { stdout: `${NV21_WORKER_EXPECTED_SHA256}  worker.py\n` };
      return { stdout: JSON.stringify({ status: 'PASS', cleanup: 'removed', attempts: [{ cost: 0.01 }] }) };
    },
  }), /NV21_NONZERO_COST_REJECTED/);
});

test('executeNv21WithSingleLease enforces acquire, heartbeat, execution, release, and busy/lost guards', async () => {
  const valid = buildNv21SyntheticCanaryRequest();
  const events = [];
  const leaseApi = {
    async acquire(_db, opts) {
      events.push(['acquire', opts.employeeId, opts.resourceId, opts.workId]);
      return {
        resource_id: NV21_RESOURCE_ID,
        employee_id: 'NV21',
        work_id: opts.workId,
        lease_token: 'tok-123',
        lease_until: new Date(Date.now() + 300000).toISOString(),
      };
    },
    async heartbeat(_db, opts) {
      events.push(['heartbeat', opts.leaseToken]);
      return true;
    },
    async release(_db, opts) {
      events.push(['release', opts.leaseToken]);
      return true;
    },
  };

  const receipt = await executeNv21WithSingleLease({
    db: {},
    leaseApi,
    workId: 'JOB-1',
    workOrder: 'GH-5935',
    sourceRevision: 'c67b2ad',
    request: valid,
    runWorker: async () => ({ ok: true, status: 'PASS', cleanup: 'removed', cost: 0, requestHash: 'abc' }),
  });

  assert.equal(receipt.ok, true);
  assert.equal(receipt.leaseToken, 'tok-123');
  assert.equal(receipt.released, true);
  assert.deepEqual(events.map((e) => e[0]), ['acquire', 'heartbeat', 'heartbeat', 'release']);

  await assert.rejects(() => executeNv21WithSingleLease({
    db: {},
    leaseApi: { ...leaseApi, async acquire() { return null; } },
    workId: 'JOB-BUSY',
    request: valid,
    runWorker: async () => { throw new Error('must not run'); },
  }), /NV21_SHARED_LEASE_BUSY/);
});
