const Module = require('node:module');
const path = require('node:path');

// EAS 28.5.0 has the same guard in the CLI and in the build plugin. Widening it as the file
// loads leaves the installed packages untouched and every other platform check as it was.
const GUARD = "['linux', 'darwin'].includes(process.platform)";
const ALLOWED = "['linux', 'darwin', 'win32'].includes(process.platform)";

function widenPlatformGuard(source, filename) {
  if (source.split(GUARD).length !== 2) {
    throw new Error(
      `Expected one platform check in ${filename}. This EAS version is not supported by eas-build-windows.`,
    );
  }
  return source.replace(GUARD, ALLOWED);
}

function allowWindowsIn(relativeFile) {
  const suffix = path.normalize(relativeFile);
  const compile = Module.prototype._compile;
  Module.prototype._compile = function (source, filename, ...rest) {
    const patched = filename.endsWith(suffix) ? widenPlatformGuard(source, filename) : source;
    return compile.call(this, patched, filename, ...rest);
  };
}

module.exports = { allowWindowsIn, widenPlatformGuard };
