import { it as test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-ignore — runtime JS module is intentionally tested without a declaration file.
import { appendSkillContextToPrompt, focusedSkillRoutingText, loadSkillRegistry, matchAndLoadSkills, parseSkillRegistry } from '../apps/tigeriq-core/skill-loader.mjs';

type Entry = { id: string; state: string; title?: string; version?: string; target?: string; summary?: string; triggers?: string };

function fixture(entries: Entry[], contents: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tigeriq-skill-'));
  const registryPath = join(dir, 'registry.yaml');
  const rows = ['version: 1', 'skills:'];
  for (const entry of entries) {
    rows.push(`  - id: ${entry.id}`);
    rows.push(`    title: ${entry.title || entry.id}`);
    rows.push(`    state: ${entry.state}`);
    rows.push(`    version: ${entry.version || '1.0.0'}`);
    rows.push(`    target: ${entry.target || 'general'}`);
    rows.push(`    summary: ${entry.summary || 'skill summary'}`);
    if (entry.triggers) rows.push(`    triggers: ${entry.triggers}`);
  }
  writeFileSync(registryPath, rows.join('\n'));
  for (const [id, content] of Object.entries(contents)) {
    const skillDir = join(dir, id);
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), content);
  }
  return { dir, registryPath, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('parser fails closed on malformed registry', () => {
  assert.throws(() => parseSkillRegistry('version: 1\nskills:\n  - title: missing-id'), /SKILL_REGISTRY_MALFORMED/);
  assert.throws(() => parseSkillRegistry('version: x\nskills:\n  - id: good\n    state: ACTIVE'), /SKILL_REGISTRY_MALFORMED/);
});

test('external skill security gate enforces default-deny semantics for incomplete records while accepting valid ones', () => {
  const incompleteRegistry = `version: 1
skills:
  - id: external-incomplete
    title: Incomplete External
    state: ACTIVE
    version: 1.0.0
    origin: external
    target: general
    summary: missing audit and provenance
`;
  assert.throws(() => parseSkillRegistry(incompleteRegistry), /SKILL_REGISTRY_REJECTED:INCOMPLETE_EXTERNAL_METADATA/);

  const validRegistry = `version: 1
skills:
  - id: external-valid
    title: Valid External
    state: ACTIVE
    version: 1.0.0
    origin: external
    provenance_url: https://github.com/example/repo
    audit_status: PASSED
    installer_reviewed: true
    capabilities_declared: read-only
    target: general
    summary: complete valid external skill
`;
  const parsed = parseSkillRegistry(validRegistry);
  assert.equal(parsed.skills.length, 1);
  assert.equal(parsed.skills[0].id, 'external-valid');
});

test('CANDIDATE skill never loads', () => {
  const f = fixture([{ id: 'candidate-only', state: 'CANDIDATE', triggers: 'routing' }], { 'candidate-only': '# Candidate' });
  try {
    assert.equal(loadSkillRegistry(f.registryPath).skills[0].state, 'CANDIDATE');
    assert.equal(matchAndLoadSkills('routing task', { registryPath: f.registryPath, baseDir: f.dir }).skills.length, 0);
  } finally { f.cleanup(); }
});

test('only relevant ACTIVE skill loads', () => {
  const f = fixture([
    { id: 'routing-skill', state: 'ACTIVE', triggers: 'routing model provider' },
    { id: 'review-skill', state: 'ACTIVE', triggers: 'review verifier' }
  ], { 'routing-skill': '# Routing\nChoose a model.', 'review-skill': '# Review\nReview independently.' });
  try {
    const result = matchAndLoadSkills('route model routing provider', { registryPath: f.registryPath, baseDir: f.dir });
    assert.deepEqual(result.skills.map((s: { id: string }) => s.id), ['routing-skill']);
    assert.match(result.contextBlock, /routing-skill/);
    assert.doesNotMatch(result.contextBlock, /review-skill/);
  } finally { f.cleanup(); }
});

test('focuses GitHub skill routing on the active step instead of historical body keywords', () => {
  const text=[
    'CURRENT_STEP=R05 — detect router defect and create coding child',
    'NEXT_ACTION=Fix Core routing and source handoff',
    'WORKSTREAM_ID=core-router',
    'CAPABILITY=reasoning',
    '',
    'Historical Q11: screenshot visual layout accessibility UI verification',
  ].join('\n');
  const focused=focusedSkillRoutingText(text);
  assert.match(focused,/CURRENT_STEP=R05/);
  assert.match(focused,/Core routing/);
  assert.doesNotMatch(focused,/screenshot|visual layout|accessibility/);
});

test('missing SKILL.md is skipped with evidence', () => {
  const f = fixture([{ id: 'missing-skill', state: 'ACTIVE', triggers: 'missing' }]);
  try {
    const result = matchAndLoadSkills('missing', { registryPath: f.registryPath, baseDir: f.dir });
    assert.equal(result.skills.length, 0);
    assert.deepEqual(result.skipped, [{ id: 'missing-skill', reason: 'MISSING_SKILL_FILE' }]);
  } finally { f.cleanup(); }
});

test('max three skills and context budget are hard limits', () => {
  const entries = [1, 2, 3, 4].map(n => ({ id: `skill-${n}`, state: 'ACTIVE', triggers: 'shared routing' }));
  const contents = Object.fromEntries(entries.map((entry, i) => [entry.id, 'x'.repeat(1200 + i)]));
  const f = fixture(entries, contents);
  try {
    const maxThree = matchAndLoadSkills('shared routing', { registryPath: f.registryPath, baseDir: f.dir, maxSkills: 3, maxChars: 6000 });
    assert.equal(maxThree.skills.length, 3);
    const result = matchAndLoadSkills('shared routing', { registryPath: f.registryPath, baseDir: f.dir, maxSkills: 3, maxChars: 2500 });
    assert.ok(result.skills.length <= 3);
    assert.ok(result.totalChars <= 2500);
    const oversized = fixture([{ id: 'oversized', state: 'ACTIVE', triggers: 'routing' }], { oversized: 'x'.repeat(7000) });
    try {
      const blocked = matchAndLoadSkills('routing', { registryPath: oversized.registryPath, baseDir: oversized.dir, maxChars: 6000 });
      assert.equal(blocked.skills.length, 0);
      assert.equal(blocked.totalChars, 0);
      assert.equal(blocked.skipped[0]?.reason, 'CONTEXT_BUDGET');
    } finally { oversized.cleanup(); }
  } finally { f.cleanup(); }
});

test('manager prompt integration appends only matched ACTIVE skill context', () => {
  const f = fixture([
    { id: 'role-separation', state: 'ACTIVE', triggers: 'review reviewer implementation' },
    { id: 'candidate-nope', state: 'CANDIDATE', triggers: 'review' }
  ], { 'role-separation': '# Role Separation\nIndependent review.', 'candidate-nope': '# Candidate' });
  try {
    const matched = matchAndLoadSkills('implementation review reviewer', { registryPath: f.registryPath, baseDir: f.dir });
    const prompt = appendSkillContextToPrompt('BASE MANAGER PROMPT', matched.contextBlock);
    assert.match(prompt, /BASE MANAGER PROMPT/);
    assert.match(prompt, /role-separation/);
    assert.doesNotMatch(prompt, /candidate-nope/);
  } finally { f.cleanup(); }
});

test('Core manager invokes loader and appends matched skill context', () => {
  const core = readFileSync(join(process.cwd(), 'apps/tigeriq-core/core.mjs'), 'utf8');
  assert.match(core, /matchAndLoadSkills\(focusedSkillRoutingText\(goal\)\)/);
  assert.match(core, /appendSkillContextToPrompt\(basePrompt,skillContext\.contextBlock\)/);
  assert.match(core, /SKILL_REGISTRY_REJECTED/);
  assert.match(core, /SKILL_CONTEXT_LOADED/);
});

test('Owner 3D requests route to verified ACTIVE CAD skill without autoloading unrelated skills', () => {
  const registryPath = join(process.cwd(), 'docs/skills/registry.yaml');
  const registry = parseSkillRegistry(readFileSync(registryPath, 'utf8'));
  const cad = registry.skills.find((skill: Entry) => skill.id === 'product-3d-engineering');
  assert.equal(cad?.state, 'ACTIVE');
  for (const prompt of ['vẽ 3d', 'thiết kế giá đỡ in 3D', 'sửa STEP và STL']) {
    const selected = matchAndLoadSkills(prompt, { registryPath });
    assert.ok(selected.skills.some((skill: Entry) => skill.id === 'product-3d-engineering'),
      'CAD must load for: ' + prompt + ' / skipped=' + JSON.stringify(selected.skipped));
    assert.ok(selected.totalChars <= 6000);
  }
});

test('all ACTIVE registry skills have canonical contract files and fields', () => {
  const registryPath = join(process.cwd(), 'docs/skills/registry.yaml');
  const registry = parseSkillRegistry(readFileSync(registryPath, 'utf8'));
  assert.equal(registry.skills.length, 24);
  for (const id of ['frontend-engineering','backend-engineering','bounded-edge-device-observability','bounded-local-visual-inference']) {
    assert.equal(registry.skills.find((skill: Entry) => skill.id === id)?.state,'CANDIDATE');
  }
  assert.equal(registry.skills.find((skill: Entry) => skill.id === 'objective-amplification-review')?.state,'ACTIVE');
  assert.equal(new Set(registry.skills.map((skill: Entry) => skill.id)).size, registry.skills.length);

  for (const skill of registry.skills) {
    assert.ok(skill.version, `${skill.id} must have version`);
    assert.ok(skill.provenance_batch, `${skill.id} must have provenance_batch`);
    assert.ok(skill.source_log, `${skill.id} must have source_log`);
    assert.ok(skill.target, `${skill.id} must have target`);
  }

  const active = registry.skills.filter((skill: Entry) => skill.state === 'ACTIVE');
  assert.equal(active.length, 18);
  const requiredHeadings = [
    '## Identity',
    '## Trigger',
    '## Input',
    '## Steps',
    '## Tools / Output',
    '## Acceptance',
    '## Evidence',
    '## Fallback',
    '## Safety',
    '## Non-goals',
  ];

  for (const skill of active) {
    const skillPath = join(process.cwd(), 'docs/skills', skill.id, 'SKILL.md');
    const skillContent = readFileSync(skillPath, 'utf8');
    for (const heading of requiredHeadings) {
      assert.ok(skillContent.includes(heading), `${skill.id} missing ${heading}`);
    }
    assert.ok(skillContent.includes(`- ID: ${skill.id}`), `${skill.id} identity mismatch`);
    assert.ok(skillContent.includes(`- Version: ${skill.version}`), `${skill.id} version mismatch`);
    assert.ok(skillContent.includes('- State: ACTIVE'), `${skill.id} state mismatch`);
    assert.ok(skillContent.includes(`- Target: ${skill.target}`), `${skill.id} target mismatch`);
  }

  const contextual = registry.skills.find((skill: Entry) => skill.id === 'contextual-skill-loading');
  assert.equal(contextual?.state, 'CANDIDATE');
});

test('adaptive evidence is scoped, exact-version, deduplicated, quality-verified and shadow-only', () => {
  const f=fixture([{id:'aaa-skill',state:'ACTIVE',triggers:'routing'},{id:'zzz-skill',state:'ACTIVE',triggers:'routing'}],{'aaa-skill':'A','zzz-skill':'Z'});
  try{
    const rows=Array.from({length:10},(_,i)=>{
      const skillId=i<5?'aaa-skill':'zzz-skill',jobId='JOB-'+i;
      return {skillId,version:'1.0.0',objectiveId:'OBJ',taskKind:'ai',jobId,dedupeKey:jobId+'::'+skillId+'::1.0.0',evidenceRef:'CORE_JOB:'+jobId,verified:true,qualityVerified:true,outcome:i<5?'failed':'completed'};
    });
    const evidence=[...rows,rows[9],{...rows[9],jobId:'OTHER',dedupeKey:'OTHER::zzz-skill::1.0.0',evidenceRef:'CORE_JOB:OTHER',objectiveId:'OTHER'},{...rows[9],jobId:'UNKNOWN',dedupeKey:'UNKNOWN::zzz-skill::1.0.0',evidenceRef:'CORE_JOB:UNKNOWN',qualityVerified:false}];
    const result=matchAndLoadSkills('routing',{registryPath:f.registryPath,baseDir:f.dir,outcomeEvidence:evidence,learningScope:{objectiveId:'OBJ',taskKind:'ai'}});
    assert.deepEqual(result.adaptiveShadow.baseline,['aaa-skill','zzz-skill']);
    assert.deepEqual(result.adaptiveShadow.proposed,['zzz-skill','aaa-skill']);
    assert.equal(result.adaptiveShadow.profiles.find((x:any)=>x.skillId==='zzz-skill').sampleCount,5);
    assert.deepEqual(result.skills.map((x:any)=>x.id),['aaa-skill','zzz-skill']);
  }finally{f.cleanup();}
});
