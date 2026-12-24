#!/usr/bin/env node
// Runs Expo's official eas-cli-local-build-plugin on Windows. EAS CLI starts this file through
// EAS_LOCAL_BUILD_PLUGIN_PATH. Only the Unix-only parts are replaced.
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

const { allowWindowsIn } = require('./allow-windows.cjs');

// EAS joins its helper directory to PATH with ':', which hides every program on Windows.
function withWindowsPath(env, binDirectory) {
  const prefix = `${binDirectory}:`;
  if (!env?.PATH?.startsWith(prefix)) return env;
  return { ...env, PATH: `${binDirectory};${env.PATH.slice(prefix.length)}` };
}

// EAS runs `bash -c "exec ./gradlew <command> --profile <flags>"`.
function gradleArguments(command, args) {
  if (command !== 'bash' || args[0] !== '-c') return null;
  return /^exec \.\/gradlew (.+)$/.exec(args[1])?.[1].trim() ?? null;
}

function createSpawn({ spawn, tar, binDirectory, afterUnpack = () => {} }) {
  async function unpack(archive, destination, strip) {
    await tar.x({ cwd: destination, strip, file: archive });
    afterUnpack(destination);
  }

  return (command, args = [], options = {}) => {
    const windowsOptions = options.env
      ? { ...options, env: withWindowsPath(options.env, binDirectory) }
      : options;

    const gradle = gradleArguments(command, args);
    if (gradle) {
      const line = `".\\gradlew.bat ${gradle} --no-daemon"`;
      return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], {
        ...windowsOptions,
        windowsVerbatimArguments: true,
      });
    }
    if (command === 'tar' && args[0] === '-C' && args[4] === '-zxf') {
      return unpack(args[5], args[1], Number(args[3]));
    }
    // Windows has no Unix permission bits to normalize after unpacking.
    if (command === 'chmod') return Promise.resolve();
    if (command === 'bash' || command === 'tar') {
      return Promise.reject(
        new Error(`EAS ran an unsupported Unix command on Windows: ${command} ${args.join(' ')}`),
      );
    }
    return spawn(command, args, windowsOptions);
  };
}

function copyIncludedFiles(files, projectDirectory) {
  for (const { source, target } of files) {
    const destination = path.join(projectDirectory, target);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
  }
}

function assertSupportedJob(job) {
  if (job.mode && job.mode !== 'build') {
    throw new Error(`EAS "${job.mode}" builds need bash steps, so they cannot run on Windows.`);
  }
  if (Object.values(job.hooks ?? {}).some((steps) => steps?.length)) {
    throw new Error('EAS job hooks need bash steps, so they cannot run on Windows.');
  }
}

function writeSetEnv(binDirectory) {
  const script = path.join(__dirname, 'set-env.cjs');
  fs.writeFileSync(path.join(binDirectory, 'set-env.cmd'), `@node "${script}" %*\r\n`);
}

function run() {
  // Windows calls this variable "Path". EAS copies the environment and then reads "PATH".
  const searchPath = process.env.PATH;
  delete process.env.PATH;
  process.env.PATH = searchPath;

  const fromPlugin = createRequire(require.resolve('eas-cli-local-build-plugin/package.json'));
  const fromBuildTools = createRequire(fromPlugin.resolve('@expo/build-tools'));
  allowWindowsIn('eas-cli-local-build-plugin/dist/checkRuntime.js');

  const { workingdir } = fromPlugin('./dist/config.js').default;
  const binDirectory = path.join(workingdir, 'bin');
  const includedFiles = JSON.parse(process.env.EAS_BUILD_WINDOWS_INCLUDE ?? '[]');
  let projectRootDirectory = '.';

  const turtleSpawn = fromBuildTools('@expo/turtle-spawn');
  turtleSpawn.default = createSpawn({
    spawn: turtleSpawn.default,
    tar: fromPlugin('tar'),
    binDirectory,
    // Git ignores these files, so EAS leaves them out. Expo needs them in the same place to
    // calculate the same runtime version in the copy as in the project.
    afterUnpack: (destination) =>
      copyIncludedFiles(includedFiles, path.join(destination, projectRootDirectory)),
  });

  const fsExtra = fromPlugin('fs-extra');
  const remove = fsExtra.remove;
  fsExtra.remove = async (target) => {
    // The launcher removes the working directory once Gradle has released it.
    if (path.resolve(target) !== path.resolve(workingdir)) await remove(target);
  };

  const build = fromPlugin('./dist/build.js');
  const buildAsync = build.buildAsync;
  build.buildAsync = async (job, metadata) => {
    assertSupportedJob(job);
    projectRootDirectory = job.projectRootDirectory ?? '.';
    return buildAsync(job, metadata);
  };

  const executables = fromBuildTools('./utils/prepareBuildExecutable.js');
  executables.prepareExecutableAsync = async (ctx) => writeSetEnv(ctx.buildExecutablesDirectory);

  fromPlugin('./dist/main.js');
}

if (require.main === module) run();

module.exports = {
  assertSupportedJob,
  copyIncludedFiles,
  createSpawn,
  gradleArguments,
  withWindowsPath,
};
