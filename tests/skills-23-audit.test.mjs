import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSkillRegistry, matchAndLoadSkills } from '../apps/tigeriq-core/skill-loader.mjs';

test('Audit all 23 registry skills: unique IDs, valid ACTIVE/CANDIDATE separation, and existing source_log files', () => {
  const root = process.cwd();
  const registryPath = join(root, 'docs/skills/registry.yaml');
  const registry = parseSkillRegistry(readFileSync(registryPath, 'utf8'));

  assert.equal(registry.skills.length, 24);
  assert.equal(new Set(registry.skills.map((s) => s.id)).size, 24);

  const active = registry.skills.filter((s) => s.state === 'ACTIVE');
  const candidate = registry.skills.filter((s) => s.state === 'CANDIDATE');
  const validated = registry.skills.filter((s) => s.state === 'VALIDATED');
  assert.equal(active.length, 18);
  assert.equal(candidate.length, 6);
  assert.equal(validated.length, 0);

  for (const s of registry.skills) {
    assert.ok(s.version && s.provenance_batch && s.source_log && s.target, `Incomplete metadata for ${s.id}`);
    const refPath = join(root, 'docs/skills', s.source_log);
    assert.equal(existsSync(refPath), true, `Missing source_log for ${s.id}: ${refPath}`);
  }

  // Ensure CANDIDATE skills never auto-load even when matched by exact triggers
  for (const c of candidate) {
    const loaded = matchAndLoadSkills(String(c.triggers || c.id), { registryPath });
    assert.equal(loaded.skills.some((x) => x.id === c.id), false, `CANDIDATE skill ${c.id} must not load`);
  }
});
