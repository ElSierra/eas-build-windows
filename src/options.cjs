const path = require('node:path');

const ARCHITECTURES = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'];
const RESERVED = ['--platform', '-p', '--local'];

// Splits this tool's options from the ones passed on to `eas build`.
function parseOptions(argv, projectDirectory) {
  const options = {
    arch: null,
    buildCache: true,
    easArguments: [],
    envFiles: [],
    include: [],
    jvmargs: null,
    keep: false,
    workers: null,
  };
  const args = [...argv];
  while (args.length > 0) {
    const arg = args.shift();
    const value = () => {
      if (args.length === 0) throw new Error(`${arg} needs a value.`);
      return args.shift();
    };
    if (arg === '--keep') options.keep = true;
    else if (arg === '--no-build-cache') options.buildCache = false;
    else if (arg === '--jvmargs') options.jvmargs = value();
    else if (arg === '--arch') {
      options.arch = value();
      if (!options.arch.split(',').every((name) => ARCHITECTURES.includes(name))) {
        throw new Error(`--arch accepts a comma-separated list of ${ARCHITECTURES.join(', ')}.`);
      }
    } else if (arg === '--workers') {
      options.workers = Number(value());
      if (!Number.isInteger(options.workers) || options.workers < 1) {
        throw new Error('--workers needs a whole number above 0.');
      }
    } else if (arg === '--env-file') options.envFiles.push(path.resolve(projectDirectory, value()));
    else if (arg === '--include') {
      const source = path.resolve(projectDirectory, value());
      const target = path.relative(projectDirectory, source);
      if (target.startsWith('..') || path.isAbsolute(target)) {
        throw new Error(`--include only accepts files inside the project: ${source}`);
      }
      options.include.push({ source, target });
    } else if (RESERVED.includes(arg.split('=')[0])) {
      throw new Error(`${arg} is set for you: this tool only runs local Android builds.`);
    } else options.easArguments.push(arg);
  }
  return options;
}

module.exports = { parseOptions };
