// GH-5833: isolated ControlPhone window scope predicate.
// No OS input, authentication, network, or public route is implemented here.
// Caller must separately authenticate Owner, bind a fresh frame and re-observe
// immediately before any app-scoped dispatch; this predicate is not a release gate.
export function validateWindowScope(expected, observed, point) {
  // Only accept independently observed, server-side window identity. This is
  // a pure preflight predicate, not authorization or an input dispatcher.
  const id = v => typeof v === 'string' && v.length > 0;
  const pos = v => Number.isSafeInteger(v) && v > 0;
  const fail = reason => ({ok:false, reason});
  if (!expected || !observed) return fail('WINDOW_UNKNOWN');
  if (!id(expected.hwnd) || !pos(expected.pid) || !id(expected.processStartId) ||
      !id(expected.generation) || !id(expected.frameId)) return fail('IDENTITY_UNKNOWN');
  for (const k of ['hwnd','pid','processStartId','generation','frameId']) {
    if (observed[k] !== expected[k]) return fail('STALE_OR_WRONG_WINDOW');
  }
  if (observed.visible !== true || observed.minimized !== false ||
      observed.occluded !== false || observed.systemDialog !== false ||
      observed.clientVerified !== true) return fail('WINDOW_UNSAFE');
  if (!pos(observed.width) || !pos(observed.height)) return fail('INVALID_CLIENT_RECT');
  if (!point || !Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y) ||
      point.x < 0 || point.y < 0 || point.x >= observed.width ||
      point.y >= observed.height) return fail('OUTSIDE_CLIENT_RECT');
  return {ok:true};
}
