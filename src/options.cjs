const path = require('node:path');

const RESERVED = ['--platform', '-p', '--local'];

// Splits this tool's options from the ones passed on to `eas build`.
function parseOptions(argv, projectDirectory) {
  const options = { easArguments: [], envFiles: [], include: [], keep: false, jvmargs: null };
  const args = [...argv];
  while (args.length > 0) {
    const arg = args.shift();
    const value = () => {
      if (args.length === 0) throw new Error(`${arg} needs a value.`);
      return args.shift();
    };
    if (arg === '--keep') options.keep = true;
    else if (arg === '--jvmargs') options.jvmargs = value();
    else if (arg === '--env-file') options.envFiles.push(path.resolve(projectDirectory, value()));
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
