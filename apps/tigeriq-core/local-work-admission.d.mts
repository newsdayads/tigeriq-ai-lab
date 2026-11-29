export const API_DOCTOR_SAME_STATE_WINDOW_MS: number;
export function periodicLocalProbeMode(row?: {runtime_binding?: string; provider?: string; employee_id?: string}): 'metadata_only' | 'functional';
export function shouldAnalyzeApiDoctorItem(row?: {action?: string; probe?: string; failureClass?: string}): boolean;
