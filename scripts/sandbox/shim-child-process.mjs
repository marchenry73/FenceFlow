// Stands in for node:child_process inside the sandbox. Spawning is allowed;
// spawning a way OUT of this machine is not.
const real = process.getBuiltinModule('node:child_process');

// Commands that are themselves a network call. Deliberately a short list:
// blocking all children would mark an offline test "live", which is the error
// this sandbox exists to find.
const OUTBOUND = /(^|[\\/])(supabase|curl|gh|psql|npx|wget|ssh|scp)(\.(exe|cmd|bat|ps1))?$/i;

function head(cmd) {
  return String(cmd).trim().replace(/^["']|["']$/g, '').split(/\s+/)[0];
}

function guard(name, fn) {
  return function (cmd, ...rest) {
    const h = head(cmd);
    if (OUTBOUND.test(h)) {
      throw new Error(`NO-NETWORK: ${name} spawned ${h}`);
    }
    // `npx supabase ...` arrives as cmd="npx" (already caught) but a direct
    // `cmd.exe /c npx ...` hides it in the arguments, so look there too.
    const args = Array.isArray(rest[0]) ? rest[0] : [];
    for (const a of args) {
      if (OUTBOUND.test(head(a))) {
        throw new Error(`NO-NETWORK: ${name} spawned ${h} with ${head(a)}`);
      }
    }
    return fn.apply(this, [cmd, ...rest]);
  };
}

export const spawn = guard('spawn', real.spawn);
export const spawnSync = guard('spawnSync', real.spawnSync);
export const exec = guard('exec', real.exec);
export const execSync = guard('execSync', real.execSync);
export const execFile = guard('execFile', real.execFile);
export const execFileSync = guard('execFileSync', real.execFileSync);
export const fork = guard('fork', real.fork);
export const ChildProcess = real.ChildProcess;
export default { spawn, spawnSync, exec, execSync, execFile, execFileSync, fork, ChildProcess };
