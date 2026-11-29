// GH-5833: isolated policy for an app-scoped input adapter. No transport or dispatch.
// All context fields must come from verified server state, never from request JSON.
export const FRAME_MAX_AGE_MS=750;
export function preflight(request, context, now) {
  const deny = reason => ({ok:false, reason});
  const origin = 'https://boxphone.tigeriq.io.vn';
  const {session, activeSessionId, frame, lastSequence, allowedDeviceIds, currentDeviceIds} = context ?? {};
  if (!Number.isSafeInteger(now) || session?.verifiedOwner !== true || session.audience !== origin ||
      typeof session.id !== 'string' || !session.id || session.id !== activeSessionId ||
      !Number.isSafeInteger(session.expiresAt) || now >= session.expiresAt)
    return deny('SESSION_DENIED');
  if (context.origin !== origin || context.sameOrigin !== true || context.csrfVerified !== true)
    return deny('ORIGIN_DENIED');
  if (!request || !frame || typeof frame.id !== 'string' || !frame.id || request.frameId !== frame.id ||
      frame.sessionId !== session.id || !Number.isSafeInteger(frame.capturedAt) ||
      frame.capturedAt > now || now - frame.capturedAt >= FRAME_MAX_AGE_MS)
    return deny('STALE_FRAME');
  if (!Number.isSafeInteger(lastSequence) || lastSequence < 0 ||
      !Number.isSafeInteger(request.sequence) || request.sequence !== lastSequence + 1)
    return deny('SEQUENCE_DENIED');
  if (!Array.isArray(allowedDeviceIds) || !Array.isArray(currentDeviceIds) ||
      !Array.isArray(frame.deviceIds) || !currentDeviceIds.length ||
      new Set(currentDeviceIds).size !== currentDeviceIds.length ||
      frame.deviceIds.length !== currentDeviceIds.length ||
      !currentDeviceIds.every((id,i) => typeof id === 'string' && id.length > 0 &&
        id === frame.deviceIds[i] && allowedDeviceIds.includes(id)))
    return deny('DEVICE_SCOPE_DENIED');
  // No shell, clipboard, administrative actions or unverified focus/text route.
  if (!['tap','swipe','scroll'].includes(request.action)) return deny('ACTION_DENIED');
  // Coordinate validation is separately mandatory via window-scope.mjs.
  return {ok:true, sequence:request.sequence};
}
