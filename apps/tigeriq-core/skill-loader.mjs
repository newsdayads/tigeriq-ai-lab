import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAgencyRoleReferences } from './agency-agent-reference.mjs';
import { scopedSkillLearningProfile } from './skill-effectiveness.mjs';
import { compactMicroSkillContent } from './token-economizer.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEFAULT_REGISTRY = join(REPO_ROOT, 'docs', 'skills', 'registry.yaml');
const ALLOWED_STATES = new Set(['CANDIDATE', 'VALIDATED', 'ACTIVE', 'DEPRECATED', 'REJECTED']);
const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

function scalar(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1);
  }
  return text;
}

export function parseSkillRegistry(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('SKILL_REGISTRY_EMPTY');
  if (raw.includes('\t')) throw new Error('SKILL_REGISTRY_MALFORMED:TABS');
  const lines = raw.replace(/\r/g, '').split('\n');
  const versionLine = lines.find(line => /^version:\s*/.test(line));
  const version = Number(scalar(versionLine?.replace(/^version:\s*/, '')));
  if (!Number.isInteger(version) || version < 1) throw new Error('SKILL_REGISTRY_MALFORMED:VERSION');

  const skillsIndex = lines.findIndex(line => /^skills:\s*$/.test(line));
  if (skillsIndex < 0) throw new Error('SKILL_REGISTRY_MALFORMED:SKILLS_MISSING');

  const skills = [];
  let current = null;
  const allowedFields = new Set(['id', 'title', 'state', 'version', 'provenance_batch', 'source_log', 'target', 'summary', 'triggers', 'origin', 'provenance_url', 'audit_status', 'installer_reviewed', 'capabilities_declared']);

  const pushCurrent = () => {
    if (!current) return;
    if (!current.id || !SKILL_ID_RE.test(current.id)) throw new Error('SKILL_REGISTRY_MALFORMED:SKILL_ID');
    if (!ALLOWED_STATES.has(current.state)) throw new Error(`SKILL_REGISTRY_MALFORMED:STATE:${current.id}`);
    if (current.origin === 'external') {
      const isReviewed = current.installer_reviewed === 'true' || current.installer_reviewed === true;
      if (!current.provenance_url || current.audit_status !== 'PASSED' || !isReviewed || !current.capabilities_declared) {
        throw new Error(`SKILL_REGISTRY_REJECTED:INCOMPLETE_EXTERNAL_METADATA:${current.id}`);
      }
    }
    if (skills.some(skill => skill.id === current.id)) throw new Error(`SKILL_REGISTRY_MALFORMED:DUPLICATE:${current.id}`);
    skills.push(current);
    current = null;
  };

  for (let i = skillsIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^[^\s]/.test(line)) throw new Error(`SKILL_REGISTRY_MALFORMED:UNEXPECTED_TOP_LEVEL:${i + 1}`);

    const item = line.match(/^  - id:\s*(.+?)\s*$/);
    if (item) {
      pushCurrent();
      current = { id: scalar(item[1]) };
      continue;
    }

    const field = line.match(/^    ([a-zA-Z0-9_-]+):\s*(.*?)\s*$/);
    if (!field || !current || !allowedFields.has(field[1])) {
      throw new Error(`SKILL_REGISTRY_MALFORMED:LINE:${i + 1}`);
    }
    current[field[1]] = scalar(field[2]);
  }
  pushCurrent();
  if (!skills.length) throw new Error('SKILL_REGISTRY_MALFORMED:NO_SKILLS');
  return { version, skills };
}

const registryCache = new Map();
const skillFileCache = new Map();
const tokenSetCache = new WeakMap();

export function loadSkillRegistry(registryPath = DEFAULT_REGISTRY) {
  const resolved = resolve(registryPath);
  let st;
  try {
    st = statSync(resolved);
  } catch (error) {
    registryCache.delete(resolved);
    throw new Error(`SKILL_REGISTRY_UNREADABLE:${error?.code || error?.message || 'UNKNOWN'}`);
  }
  const stamp = `${st.mtimeMs}:${st.size}`;
  const cached = registryCache.get(resolved);
  if (cached && cached.stamp === stamp) {
    return cached.parsed;
  }
  let raw;
  try {
    raw = readFileSync(resolved, 'utf8');
  } catch (error) {
    registryCache.delete(resolved);
    throw new Error(`SKILL_REGISTRY_UNREADABLE:${error?.code || error?.message || 'UNKNOWN'}`);
  }
  const parsed = parseSkillRegistry(raw);
  registryCache.set(resolved, { stamp, parsed });
  return parsed;
}

function readSkillContentCached(filePath) {
  let st;
  try {
    st = statSync(filePath);
  } catch {
    skillFileCache.delete(filePath);
    return { status: 'MISSING' };
  }
  const stamp = `${st.mtimeMs}:${st.size}`;
  const cached = skillFileCache.get(filePath);
  if (cached && cached.stamp === stamp) {
    return cached.result;
  }
  let content;
  try {
    content = readFileSync(filePath, 'utf8').trim();
  } catch {
    skillFileCache.delete(filePath);
    return { status: 'UNREADABLE' };
  }
  const result = content ? { status: 'OK', content, chars: content.length, bytes: Buffer.byteLength(content, 'utf8') } : { status: 'EMPTY' };
  skillFileCache.set(filePath, { stamp, result });
  return result;
}

function tokens(value) {
  return new Set((String(value || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(token => token.length >= 3 || token === '3d' || token === 'vẽ'));
}

function getSkillTokens(skill) {
  let set = tokenSetCache.get(skill);
  if (!set) {
    set = tokens([skill.id, skill.title, skill.target, skill.summary, skill.triggers].filter(Boolean).join(' '));
    tokenSetCache.set(skill, set);
  }
  return set;
}

function relevanceScore(objective, skill, queryTokens = null) {
  const query = queryTokens || tokens(objective);
  if (!query.size) return 0;
  const metadata = getSkillTokens(skill);
  let score = 0;
  for (const token of query) if (metadata.has(token)) score += 1;
  const normalizedObjective = String(objective || '').toLowerCase();
  if (normalizedObjective.includes(String(skill.id || '').toLowerCase())) score += 8;
  return score;
}

export function focusedSkillRoutingText(objectiveText = '') {
  const text=String(objectiveText||'');
  const lines=text.replace(/\r/g,'').split('\n');
  const fields=['CURRENT_STEP','NEXT_ACTION','WORKSTREAM_ID','CAPABILITY'];
  const focused=[];
  for(const key of fields){
    const prefix=key+'=';
    const line=lines.find(value=>value.startsWith(prefix));
    const value=line?.slice(prefix.length).trim()||'';
    if(value)focused.push(prefix+value);
  }
  return focused.some(line=>line.startsWith('CURRENT_STEP=')||line.startsWith('NEXT_ACTION='))
    ? focused.join('\n').slice(0,4000)
    : text;
}

export function matchAndLoadSkills(objectiveText = '', options = {}) {
  const registryPath = options.registryPath || DEFAULT_REGISTRY;
  const baseDir = resolve(options.baseDir || dirname(registryPath));
  const maxSkills = Math.max(0, Math.min(3, Number(options.maxSkills ?? 3) || 0));
  const maxChars = Math.max(0, Math.min(6500, Number(options.maxChars ?? 6500) || 0));
  const registry = loadSkillRegistry(registryPath);
  const skipped = [];

  const queryTokens = tokens(objectiveText);
  const ranked = registry.skills
    .filter(skill => skill.state === 'ACTIVE')
    .map(skill => ({ skill, score: relevanceScore(objectiveText, skill, queryTokens) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.skill.id.localeCompare(b.skill.id));

  // Advisory comparison only: never change loaded skills until an accepted canary.
  const adaptiveProfiles = options.learningScope ? ranked.map(({skill,score})=>({
    ...scopedSkillLearningProfile(skill,options.outcomeEvidence,options.learningScope),relevance:score
  })) : [];
  const shadowOrder = [];
  for (const relevance of [...new Set(adaptiveProfiles.map(x=>x.relevance))]) {
    const group=adaptiveProfiles.filter(x=>x.relevance===relevance);
    const enough=group.every(x=>x.confidence==='SUFFICIENT_SAMPLE');
    const sorted=group.slice().sort((a,b)=>b.posterior-a.posterior||a.skillId.localeCompare(b.skillId));
    const separated=sorted.length>1 && sorted.every((x,i)=>i===0||sorted[i-1].posterior-x.posterior>=0.2);
    shadowOrder.push(...(enough&&separated?sorted:group).map(x=>x.skillId));
  }
  const adaptiveShadow = options.learningScope ? { mode:'SHADOW_ONLY', baseline:ranked.map(x=>x.skill.id),
    proposed:shadowOrder, profiles:adaptiveProfiles } : null;

  // Reserve a bounded slot for a verified reference before ACTIVE skills
  // occupy the context. Without this, source installation never reaches jobs.
  const agencyCandidate = ranked.length && maxSkills > 0 ? loadAgencyRoleReferences(objectiveText, {
    catalogRoot: options.agencyCatalogRoot,
    maxRoles: 1,
  }) : { contextBlock:'', references:[], status:'NO_ACTIVE_SKILL_MATCH' };
  const agencyReservedChars = agencyCandidate.contextBlock.length;
  const skillBudget = agencyReservedChars && maxChars > agencyReservedChars + 256
    ? maxChars - agencyReservedChars - 120 : maxChars;
  const loaded = [];
  let totalChars = 0;

  for (const { skill, score } of ranked) {
    if (loaded.length >= maxSkills) break;
    if (!SKILL_ID_RE.test(skill.id)) {
      skipped.push({ id: skill.id || 'UNKNOWN', reason: 'INVALID_SKILL_ID' });
      continue;
    }
    const path = join(baseDir, skill.id, 'SKILL.md');
    const fileRes = readSkillContentCached(path);
    if (fileRes.status === 'MISSING') {
      skipped.push({ id: skill.id, reason: 'MISSING_SKILL_FILE' });
      continue;
    }
    if (fileRes.status === 'UNREADABLE') {
      skipped.push({ id: skill.id, reason: 'UNREADABLE_SKILL_FILE' });
      continue;
    }
    if (fileRes.status === 'EMPTY') {
      skipped.push({ id: skill.id, reason: 'EMPTY_SKILL_FILE' });
      continue;
    }
    const rawContent = fileRes.content;
    const content = options.compact ? compactMicroSkillContent(skill, rawContent, options.microSkillMaxChars || 420) : rawContent;
    const chars = content.length;
    const bytes = Buffer.byteLength(content, 'utf8');
    if (chars > skillBudget - totalChars) {
      skipped.push({ id: skill.id, reason: 'CONTEXT_BUDGET' });
      continue;
    }
    loaded.push({ ...skill, score, content, chars, bytes });
    totalChars += chars;
  }

  // Agency personas are lower-trust, verified advisory references, never
  // separate workers or ACTIVE registry entries. Keep the original budget.
  const agency = loaded.length ? agencyCandidate
    : { contextBlock:'', references:[], status:'NO_ACTIVE_SKILL_MATCH' };
  const agencyBlock = agency.contextBlock && agency.contextBlock.length <= maxChars - totalChars
    ? agency.contextBlock : '';
  const contextBlock = loaded.length
    ? ['ACTIVE SKILLS (use only when relevant; never expand permissions):',
       ...loaded.map(skill => `[SKILL ${skill.id} v${skill.version || 'unknown'}]\n${skill.content}`),
       ...(agencyBlock ? [agencyBlock] : [])].join('\n\n')
    : '';

  return {
    skills: loaded.map(({ content, ...skill }) => skill),
    totalChars,
    contextBlock,
    evidence: loaded.map(skill => ({ id: skill.id, version: skill.version || null, target: skill.target || null, bytes: skill.bytes })),
    skipped,
    ...(adaptiveShadow ? {adaptiveShadow} : {}),
    agencyReferences: agencyBlock ? agency.references : [],
    agencyStatus: agencyBlock ? agency.status : (agency.contextBlock ? 'CONTEXT_BUDGET' : agency.status)
  };
}

export function appendSkillContextToPrompt(basePrompt, contextBlock = '') {
  const base = String(basePrompt || '');
  const block = String(contextBlock || '').trim();
  return block ? `${base}\n\n${block}` : base;
}
