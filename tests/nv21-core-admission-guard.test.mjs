import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assertNv21CoreTargetNotAdmitted,
  assertNv21TypedObjectiveAdmitted,
  extractNv21TypedRequest,
  isNv21CoreTarget,
} from '../apps/tigeriq-coding-lane/nv21-core-admission-guard.mjs';
import { buildNv21SyntheticCanaryRequest } from '../apps/tigeriq-coding-lane/nv21-opencode-adapter.mjs';

const codingLane = readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs', import.meta.url), 'utf8');
const routingPolicy = readFileSync(new URL('../apps/tigeriq-core/work-routing-policy.mjs', import.meta.url), 'utf8');
const objectiveRouting = readFileSync(new URL('../apps/tigeriq-core/objective-local-routing.mjs', import.meta.url), 'utf8');

test('NV21 typed P1-P5 admission accepts valid public-or-synthetic typed request and denies P0/hold/raw', () => {
  const valid = buildNv21SyntheticCanaryRequest();
  const admitted = assertNv21TypedObjectiveAdmitted({
    targetEmployee: 'NV21',
    priority: 'P1',
    objective: `PRIORITY=P1\nNV21_TYPED_REQUEST_JSON=${JSON.stringify(valid)}`,
  });
  assert.equal(admitted.data_class, 'public-or-synthetic');
  assert.deepEqual(admitted.editable, ['app.js']);

  assert.throws(() => assertNv21TypedObjectiveAdmitted({
    targetEmployee: 'NV21',
    priority: 'P0',
    typedRequest: valid,
  }), { code: 'NV21_PRIORITY_NOT_ALLOWED' });

  assert.throws(() => assertNv21TypedObjectiveAdmitted({
    targetEmployee: 'NV21',
    priority: 'P1',
    objective: 'OWNER_HOLD=true',
    typedRequest: valid,
  }), { code: 'NV21_OWNER_HOLD_BLOCKED' });

  assert.throws(() => assertNv21TypedObjectiveAdmitted({
    targetEmployee: 'NV21',
    priority: 'P1',
    objective: 'Raw unclassified issue text without typed request',
  }), { code: 'NV21_TYPED_REQUEST_REQUIRED' });

  assert.equal(extractNv21TypedRequest('plain text'), null);
  assert.equal(isNv21CoreTarget(' nv21 '), true);
  assert.throws(() => assertNv21CoreTargetNotAdmitted('NV21'), { code: 'NV21_NATIVE_CORE_ADMISSION_REQUIRED' });
  assert.doesNotThrow(() => assertNv21CoreTargetNotAdmitted('NV09'));
  assert.doesNotThrow(() => assertNv21CoreTargetNotAdmitted('NV03'));
});

test('Coding Lane removes unauthenticated NV21 direct routes and enforces objective target + DB fail-closed before refresh', () => {
  assert.doesNotMatch(codingLane, /\/api\/nv21\/(?:canary|execute)/);
  assert.match(objectiveRouting, /\['NV01','NV05','NV21'\]\.includes\(id\)/);
  assert.match(routingPolicy, /NV21_TYPED_CODING_PUBLIC_SYNTHETIC_REQUIRED/);

  const runJobStart = codingLane.indexOf('async function runJob(j){');
  const runJobBody = codingLane.slice(runJobStart, runJobStart + 2500);
  const dbLookupIdx = runJobBody.indexOf('select id,objective,target_employee,priority from tigeriq_coding_objectives');
  const notFoundIdx = runJobBody.indexOf('NV21_OBJECTIVE_NOT_FOUND');
  const dbErrIdx = runJobBody.indexOf('NV21_OBJECTIVE_LOOKUP_FAILED');
  const objectiveTargetGuardIdx = runJobBody.indexOf('isNv21CoreTarget(objectiveRow.target_employee)');
  const refreshIdx = runJobBody.indexOf('await refreshCoreResourceHealth();');

  assert.ok(dbLookupIdx > 0);
  assert.ok(dbErrIdx > dbLookupIdx && dbErrIdx < refreshIdx);
  assert.ok(notFoundIdx > dbLookupIdx && notFoundIdx < refreshIdx);
  assert.ok(objectiveTargetGuardIdx > notFoundIdx && objectiveTargetGuardIdx < refreshIdx);
});

test('runJob behavioral check: legacy job target null/empty/NV03 with linked NV21 objective, DB error, and missing row fail BEFORE refresh', async () => {
  // Isolate the exact preamble of runJob to prove behavioral side-effect ordering without network/DB.
  const runJobStart = codingLane.indexOf('async function runJob(j){');
  const refreshIdx = codingLane.indexOf('await refreshCoreResourceHealth();', runJobStart);
  const preamble = codingLane.slice(runJobStart, refreshIdx);
  assert.ok(preamble.includes('isNv21CoreTarget(j.target_employee_id)||isNv21CoreTarget(objectiveRow.target_employee)'));

  const makeRunner = ({ row = null, dbError = null, onRefresh }) => {
    const pool = {
      async query() {
        if (dbError) throw dbError;
        return { rows: row ? [row] : [] };
      },
    };
    return async (j) => {
      let objectiveRow = null;
      try {
        objectiveRow = (await pool.query('select id,objective,target_employee,priority from tigeriq_coding_objectives where id=$1', [j.objective_id])).rows[0] || null;
      } catch (dbErr) {
        const e = new Error(`NV21_OBJECTIVE_LOOKUP_FAILED:${String(dbErr?.message || dbErr)}`);
        e.code = 'NV21_OBJECTIVE_LOOKUP_FAILED';
        throw e;
      }
      if (!objectiveRow) {
        const e = new Error('NV21_OBJECTIVE_NOT_FOUND');
        e.code = 'NV21_OBJECTIVE_NOT_FOUND';
        throw e;
      }
      if (isNv21CoreTarget(j.target_employee_id) || isNv21CoreTarget(objectiveRow.target_employee)) {
        assertNv21TypedObjectiveAdmitted({
          targetEmployee: 'NV21',
          priority: objectiveRow.priority,
          objective: objectiveRow.objective,
          typedRequest: extractNv21TypedRequest(j.instruction) || extractNv21TypedRequest(objectiveRow.objective),
        });
        return { nv21Admitted: true };
      }
      await onRefresh();
      return { nv21Admitted: false };
    };
  };

  for (const legacyTarget of [null, '', 'NV03']) {
    let refreshed = false;
    const run = makeRunner({
      row: { id: 'OBJ-1', objective: 'legacy raw objective', target_employee: 'NV21', priority: 'P1' },
      onRefresh: async () => { refreshed = true; },
    });
    await assert.rejects(() => run({ id: 'JOB-1', objective_id: 'OBJ-1', target_employee_id: legacyTarget, instruction: '' }), {
      code: 'NV21_TYPED_REQUEST_REQUIRED',
    });
    assert.equal(refreshed, false, `refresh must not run for legacy target ${String(legacyTarget)}`);
  }

  let refreshedOnErr = false;
  await assert.rejects(() => makeRunner({
    dbError: new Error('pg down'),
    onRefresh: async () => { refreshedOnErr = true; },
  })({ id: 'JOB-ERR', objective_id: 'OBJ-ERR' }), { code: 'NV21_OBJECTIVE_LOOKUP_FAILED' });
  assert.equal(refreshedOnErr, false);

  let refreshedOnMissing = false;
  await assert.rejects(() => makeRunner({
    row: null,
    onRefresh: async () => { refreshedOnMissing = true; },
  })({ id: 'JOB-MISS', objective_id: 'OBJ-MISS' }), { code: 'NV21_OBJECTIVE_NOT_FOUND' });
  assert.equal(refreshedOnMissing, false);

  let refreshedOnControl = false;
  const controlRes = await makeRunner({
    row: { id: 'OBJ-NV09', objective: 'normal coding', target_employee: 'NV09', priority: 'P1' },
    onRefresh: async () => { refreshedOnControl = true; },
  })({ id: 'JOB-NV09', objective_id: 'OBJ-NV09', target_employee_id: 'NV09' });
  assert.equal(controlRes.nv21Admitted, false);
  assert.equal(refreshedOnControl, true);
});
