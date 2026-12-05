import test from 'node:test';
import assert from 'node:assert/strict';
import {
  probeS7Device,
  runS7LocalInference,
  S7_APPROVED_SERIALS,
  S7_BINARY_SHA256,
  S7_MODEL_SHA256,
  s7EmployeeId,
  s7ResourceId,
  s7ResourceList,
  validateS7InferenceRequest,
} from '../apps/tigeriq-core/s7-local-inference.mjs';

test('S7 allowlist includes 7 S7s, excludes Note8, and uses non-NV resource IDs', () => {
  assert.equal(S7_APPROVED_SERIALS.length, 7);
  assert.equal(s7ResourceList().length, 7);
  assert.equal(s7EmployeeId('ce051715682c560505'), 'S7-560505');
  assert.equal(s7ResourceId('ce051715682c560505'), 'res:s7:llama-cpp:ce051715682c560505:usb');
  assert.throws(() => s7ResourceId('ce06171633f33013027e'), /S7_SERIAL_NOT_APPROVED/);
  assert.throws(() => s7ResourceId('unknown-serial'), /S7_SERIAL_NOT_APPROVED/);
});

test('validateS7InferenceRequest enforces public-or-synthetic and rejects secrets', () => {
  const valid = validateS7InferenceRequest({ data_class: 'public-or-synthetic', prompt: 'Say OK', maxTokens: 16 });
  assert.equal(valid.maxTokens, 16);
  assert.throws(() => validateS7InferenceRequest({ data_class: 'private', prompt: 'hi' }), /S7_DATA_CLASS_DENIED/);
  assert.throws(() => validateS7InferenceRequest({ data_class: 'public-or-synthetic', prompt: 'ghp_1234567890abcdef1234' }), /S7_SENSITIVE_PROMPT_DENIED/);
});

test('probeS7Device checks device online, storage, binary SHA256, and model SHA256', async () => {
  const okProbe = await probeS7Device('ce051715682c560505', {
    execImpl: async (_cmd, args) => {
      if (args.includes('get-state')) return { stdout: 'device\n' };
      return {
        stdout: `/dev/block/dm-1 10272056 7777700 2402196 77% /data\n${S7_BINARY_SHA256}  llama-simple\n${S7_MODEL_SHA256}  model.gguf\n`,
      };
    },
  });
  assert.equal(okProbe.ready, true);

  const badHashProbe = await probeS7Device('ce051715682c560505', {
    execImpl: async (_cmd, args) => {
      if (args.includes('get-state')) return { stdout: 'device\n' };
      return {
        stdout: `/dev/block/dm-1 10272056 7777700 2402196 77% /data\n${'0'.repeat(64)}  llama-simple\n${S7_MODEL_SHA256}  model.gguf\n`,
      };
    },
  });
  assert.equal(badHashProbe.ready, false);
  assert.equal(badHashProbe.reason, 'S7_ARTIFACT_MISSING_OR_HASH_MISMATCH');
});

test('runS7LocalInference enforces single Core lease and releases on completion', async () => {
  const events = [];
  const leaseApi = {
    async acquire(_db, opts) {
      events.push(['acquire', opts.resourceId, opts.workId]);
      return {
        resource_id: opts.resourceId,
        employee_id: opts.employeeId,
        work_id: opts.workId,
        lease_token: 's7-tok-1',
        lease_until: new Date(Date.now() + 120000).toISOString(),
      };
    },
    async heartbeat() { events.push(['heartbeat']); return true; },
    async release() { events.push(['release']); return true; },
  };
  const receipt = await runS7LocalInference(
    { data_class: 'public-or-synthetic', prompt: 'Say OK', maxTokens: 8 },
    {
      serial: 'ce051715682c560505',
      db: {},
      leaseApi,
      workId: 'JOB-S7-1',
      execImpl: async (_cmd, args) => {
        if (args.includes('get-state')) return { stdout: 'device\n' };
        if (args.some((a) => String(a).includes('sha256sum'))) {
          return { stdout: `/dev/block/dm-1 10272056 7777700 2402196 77% /data\n${S7_BINARY_SHA256}  llama-simple\n${S7_MODEL_SHA256}  model.gguf\n` };
        }
        return { stdout: 'llama_perf_context_print: ...\nOK\n' };
      },
    },
  );
  assert.equal(receipt.ok, true);
  assert.equal(receipt.cost, 0);
  assert.equal(receipt.released, true);
  assert.equal(receipt.output, 'OK');
  assert.deepEqual(events.map((e) => e[0]), ['acquire', 'heartbeat', 'heartbeat', 'release']);

  await assert.rejects(() => runS7LocalInference(
    { data_class: 'public-or-synthetic', prompt: 'Say OK' },
    {
      serial: 'ce051715682c560505',
      db: {},
      leaseApi: { ...leaseApi, async acquire() { return null; } },
      workId: 'JOB-S7-BUSY',
      execImpl: async (_cmd, args) => {
        if (args.includes('get-state')) return { stdout: 'device\n' };
        return { stdout: `/dev/block/dm-1 10272056 7777700 2402196 77% /data\n${S7_BINARY_SHA256}  llama-simple\n${S7_MODEL_SHA256}  model.gguf\n` };
      },
    },
  ), /S7_SHARED_LEASE_BUSY/);
});
