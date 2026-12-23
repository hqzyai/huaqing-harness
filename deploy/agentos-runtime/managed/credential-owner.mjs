/** Linux process identity for the single-writer namespace of a managed data volume. */
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

function managed(path) {
  return process.env.DSH_HOME && path === join(process.env.DSH_HOME, '.credentials.yaml.lock');
}

function startTicks(pid) {
  const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
  // comm may contain spaces and closing parentheses. Field 22 is starttime.
  const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  if (!/^\d+$/.test(start)) throw new Error('Missing Linux process start time');
  return start;
}

function identity(pid) {
  const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  if (!boot) throw new Error('Missing Linux process identity');
  return pid + ' ' + boot + ' ' + startTicks(pid) + '\n';
}

/** Preserve the original format for every other atomic writer. */
export function holderRecord(path) {
  return managed(path) ? identity(process.pid) : process.pid + '\n';
}

/** Only extend the existing double-checked takeover when PID reuse is demonstrable. */
export function credentialOwnerGone(path, record, exited) {
  if (!managed(path)) return exited(record);
  const parsed = /^([1-9]\d{0,9})(?: ([a-f0-9-]{36}) (\d+))?\n$/.exec(record);
  if (!parsed || Number(parsed[1]) > 2147483647) return false;
  const pid = Number(parsed[1]);
  try {
    const file = lstatSync(path);
    if (!file.isFile() || file.nlink !== 1) return false;
    if (exited(pid + '\n')) return true;
    // A V8 worker thread can reuse a former writer's PID but cannot own a process lock.
    const status = readFileSync('/proc/' + pid + '/status', 'utf8');
    const group = /^Tgid:\s+(\d+)$/m.exec(status);
    if (!group) return false;
    if (Number(group[1]) !== pid) return true;
    if (parsed[2]) return identity(pid) !== record;
    // Legacy PID records predate this process only if older than the lower bound
    // of its start time (btime is rounded down, Linux USER_HZ is checked at build).
    const boot = /^btime (\d+)$/m.exec(readFileSync('/proc/stat', 'utf8'));
    return !!boot && file.mtimeMs < Number(boot[1]) * 1000 + (Number(startTicks(pid)) - 1) * 10;
  } catch (error) {
    // Missing procfs or an inaccessible holder cannot authorize a takeover.
    if (['EACCES', 'EPERM', 'ENOENT', 'ESRCH'].includes(error.code)) return false;
    throw error;
  }
}
