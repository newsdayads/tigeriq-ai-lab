import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAndLoadSkills } from '../apps/tigeriq-core/skill-loader.mjs';
import { runRepresentativeAB } from '../docs/skills/objective-amplification-review/canary/representative-ab.mjs';

test('objective-amplification-review is ACTIVE, selective on stretch objectives, and not loaded for routine small edits', async () => {
  const report = await runRepresentativeAB({ writeEvidence: false });
  assert.equal(report.isolatedFixturePass, '17/17');
  assert.equal(report.objectiveSkillSelectedWhenActive, true);
  assert.ok(report.abResults.performance.speedupRatio >= 5);
  assert.equal(report.abResults.reliability.duplicatesRejected, 40);
  assert.equal(report.abResults.reliability.staleRejected, 1);
  assert.equal(report.abResults.reliability.holdRejected, 1);

  const routine = matchAndLoadSkills('fix typo in README header');
  assert.equal(routine.skills.some((s) => s.id === 'objective-amplification-review'), false);
});
