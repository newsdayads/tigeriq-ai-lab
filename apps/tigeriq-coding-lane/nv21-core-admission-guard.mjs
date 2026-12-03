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
