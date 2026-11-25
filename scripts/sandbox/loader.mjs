// Module-resolution hook: anything that imports `node:child_process` gets the
// shim beside this file instead. Named imports therefore see the wrapped
// functions, which a monkeypatch of the builtin object cannot achieve.
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SHIM = pathToFileURL(join(HERE, 'shim-child-process.mjs')).href;

export async function resolve(specifier, context, next) {
  if (specifier === 'node:child_process' || specifier === 'child_process') {
    // The shim itself must reach the real builtin; it does so through
    // process.getBuiltinModule, which never passes through this hook.
    return { url: SHIM, shortCircuit: true, format: 'module' };
  }
  return next(specifier, context);
}
