// GH-5833: strict typed input policy for one approved ControlPhone window.
// All context fields come from verified server state, never request JSON.
export const FRAME_MAX_AGE_MS=750;
const printableAscii=s=>typeof s==='string'&&s.length>=1&&s.length<=300&&/^[\x20-\x7e]+$/.test(s);
const point=p=>p&&Number.isSafeInteger(p.x)&&Number.isSafeInteger(p.y)&&p.x>=0&&p.y>=0;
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
  switch(request.action){
    case 'tap':
      if(!point(request.point))return deny('INVALID_POINT');
      break;
    case 'swipe':
      if(!point(request.start)||!point(request.end)||
         !Number.isSafeInteger(request.durationMs)||request.durationMs<80||request.durationMs>500||
         (request.start.x===request.end.x&&request.start.y===request.end.y))
        return deny('INVALID_GESTURE');
      break;
    case 'scroll':
      if(!point(request.point)||!Number.isFinite(request.deltaX)||!Number.isFinite(request.deltaY)||
         Math.abs(request.deltaX)>1||Math.abs(request.deltaY)>1||
         (request.deltaX===0&&request.deltaY===0))return deny('INVALID_SCROLL');
      break;
    case 'text':
      if(!printableAscii(request.text))return deny('INVALID_TEXT');
      break;
    default:return deny('ACTION_DENIED');
  }
  return {ok:true, sequence:request.sequence};
}
