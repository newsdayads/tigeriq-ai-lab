/**
 * Fail-closed ADB & Box Phone Farm protection guard (#504 comment 7465310479).
 * Default DENY for disruptive ADB/USB/PnP/device-key/reboot operations.
 */

const DISRUPTIVE_PATTERNS = [
  { code: 'ADB_SERVER_DISRUPTION_DENIED', re: /\badb(?:\.exe)?\b[^\r\n;|&]*\b(kill-server|start-server|reconnect|usb|tcpip|reboot|root|unroot|sideload)\b/i },
  { code: 'ADB_PORT_MERGE_OR_STOP_DENIED', re: /\b(5037|5044)\b[^\r\n;|&]*\b(kill|stop|terminate|merge|taskkill)\b|\b(kill|stop|terminate|taskkill)\b[^\r\n;|&]*\b(5037|5044|adb\.exe)\b/i },
  { code: 'PNP_USB_HUB_RESET_DENIED', re: /\b(pnputil(?:\.exe)?\s+\/(restart|disable|remove)-device|(Disable|Enable|Restart)-PnpDevice|devcon(?:\.exe)?\s+(restart|disable|remove))\b/i },
  { code: 'ADB_KEYSTORE_MUTATION_DENIED', re: /(adbkey(\.pub)?|\.android\\adbkey|persist\.sys\.usb\.config|adb_enabled|factory\s*reset|wipe\s*data)/i },
  { code: 'DEVICE_REBOOT_OR_MODE_CHANGE_DENIED', re: /\bsvc\s+usb\s+setFunctions\b|\breboot\s+-p\b/i },
];

const READ_ONLY_ADB_SUBCOMMANDS = new Set([
  'devices',
  'get-state',
  'get-serialno',
  'get-devpath',
  'version',
]);

export function assertAdbCommandAllowed(input, options = {}) {
  const text = Array.isArray(input) ? input.join(' ') : String(input || '');
  const trimmed = text.trim();
  if (!trimmed) return { allowed: true, reason: 'EMPTY_INPUT' };

  for (const rule of DISRUPTIVE_PATTERNS) {
    if (rule.re.test(trimmed)) {
      if (
        options.ownerApproved === true &&
        typeof options.singleDeviceSerial === 'string' &&
        /^[A-Za-z0-9._-]{6,32}$/.test(options.singleDeviceSerial) &&
        options.screenVerified === true &&
        Boolean(options.preBaseline) &&
        Boolean(options.rollbackPlan) &&
        !trimmed.includes('kill-server') &&
        !trimmed.includes('start-server') &&
        !trimmed.includes('reconnect offline')
      ) {
        return {
          allowed: true,
          reason: 'OWNER_SINGLE_DEVICE_EXCEPTION',
          serial: options.singleDeviceSerial,
        };
      }
      const err = new Error(`ADB_SAFETY_GUARD:${rule.code}`);
      err.code = rule.code;
      throw err;
    }
  }

  if (/\badb(?:\.exe)?\b/i.test(trimmed)) {
    const afterSerial = trimmed.replace(/^.*\badb(?:\.exe)?\b/i, '').replace(/\s+-(?:s|P|H|L)\s+\S+/g, '').trim();
    const firstCmd = (afterSerial.split(/\s+/)[0] || '').toLowerCase();
    if (firstCmd === 'shell' || READ_ONLY_ADB_SUBCOMMANDS.has(firstCmd)) {
      if (firstCmd === 'shell') {
        const shellBody = afterSerial.slice(5).trim();
        if (/\b(reboot|svc\s+usb|settings\s+put|rm\s+.*adb|chmod\s+.*adb|install\b|pm\s+install)\b/i.test(shellBody)) {
          const err = new Error('ADB_SAFETY_GUARD:ADB_SHELL_MUTATION_DENIED');
          err.code = 'ADB_SHELL_MUTATION_DENIED';
          throw err;
        }
      }
      return { allowed: true, reason: 'ADB_READ_ONLY_ALLOWED', subcommand: firstCmd };
    }
    const err = new Error(`ADB_SAFETY_GUARD:ADB_NON_READONLY_DENIED:${firstCmd || 'unknown'}`);
    err.code = 'ADB_NON_READONLY_DENIED';
    throw err;
  }

  return { allowed: true, reason: 'NON_ADB_COMMAND' };
}
