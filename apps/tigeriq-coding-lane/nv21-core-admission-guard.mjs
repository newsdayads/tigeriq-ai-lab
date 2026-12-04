import { validateNv21TypedRequest } from './nv21-opencode-adapter.mjs';

export function isNv21CoreTarget(value) {
  return String(value ?? '').trim().toUpperCase() === 'NV21';
}

export function assertNv21CoreTargetNotAdmitted(value) {
  const employee = String(value ?? '').trim().toUpperCase();
  if (isNv21CoreTarget(employee)) {
    const error = new Error('NV21_NATIVE_CORE_ADMISSION_REQUIRED');
    error.code = 'NV21_NATIVE_CORE_ADMISSION_REQUIRED';
    throw error;
  }
  return employee || null;
}

export function isNv21EligiblePriority(priority) {
  const p = String(priority ?? '').trim().toUpperCase();
  return /^P[1-5]$/.test(p);
}

export function extractNv21TypedRequest(input) {
  if (!input) return null;
  if (typeof input === 'object' && !Array.isArray(input)) {
    return validateNv21TypedRequest(input);
  }
  const text = String(input || '').trim();
  if (!text) return null;
  const marker = text.match(/NV21_TYPED_REQUEST_JSON\s*=\s*(\{[\s\S]*\})/m);
  const candidate = marker ? marker[1].trim() : (text.startsWith('{') ? text : '');
  if (!candidate) return null;
  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    const e = new Error('NV21_TYPED_REQUEST_JSON_INVALID');
    e.code = 'NV21_TYPED_REQUEST_JSON_INVALID';
    throw e;
  }
  return validateNv21TypedRequest(parsed);
}

export function assertNv21TypedObjectiveAdmitted({
  targetEmployee = null,
  priority = 'P1',
  objective = '',
  typedRequest = null,
} = {}) {
  if (!isNv21CoreTarget(targetEmployee)) return null;
  if (!isNv21EligiblePriority(priority)) {
    const e = new Error('NV21_PRIORITY_NOT_ALLOWED');
    e.code = 'NV21_PRIORITY_NOT_ALLOWED';
    throw e;
  }
  if (/\bOWNER_HOLD\s*=\s*true\b/i.test(String(objective || ''))) {
    const e = new Error('NV21_OWNER_HOLD_BLOCKED');
    e.code = 'NV21_OWNER_HOLD_BLOCKED';
    throw e;
  }
  const req = extractNv21TypedRequest(typedRequest || objective);
  if (!req) {
    const e = new Error('NV21_TYPED_REQUEST_REQUIRED');
    e.code = 'NV21_TYPED_REQUEST_REQUIRED';
    throw e;
  }
  return req;
}
