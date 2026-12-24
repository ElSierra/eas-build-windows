#!/usr/bin/env node
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { gradleOptions, stopGradleProcesses } = require('../src/gradle-processes.cjs');
const { parseOptions } = require('../src/options.cjs');

const HELP = `Usage: eas-build-windows [options] [eas build options]

Runs "eas build --platform android --local" on Windows, without WSL.

Options:
  --env-file <file>   Load environment variables before the build. Repeatable.
  --include <file>    Add a Git-ignored project file, such as google-services.json. Repeatable.
  --arch <list>       Build only these CPU types, such as arm64-v8a. Default: the app's own setting.
  --workers <n>       Gradle workers. Default: half the CPU threads, up to 8.
  --no-build-cache    Do not reuse compiled code from earlier builds.
  --jvmargs <args>    Gradle JVM arguments. Default: "-Xmx4g -XX:MaxMetaspaceSize=1g"
  --keep              Keep the build workspace for debugging.
  --help              Show this help.

Everything else goes to "eas build", for example --profile preview --output app.apk`;

function checkTools() {
  if (process.platform !== 'win32') throw new Error('Use "eas build --local" outside Windows.');
  const sdk = process.env.ANDROID_HOME;
  if (!sdk || !fs.existsSync(sdk)) throw new Error('Set ANDROID_HOME to your Android SDK folder.');
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  const version = /version "(\d+)/.exec(String(spawnSync(java, ['-version']).stderr))?.[1];
  if (!version || Number(version) < 17) {
    throw new Error('JDK 17 or newer is required. Point JAVA_HOME at its folder.');
  }
}

function removeWorkspace(workspace) {
  try {
    fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    if (fs.readdirSync(path.dirname(workspace)).length === 0) fs.rmdirSync(path.dirname(workspace));
  } catch (error) {
    console.warn(`Could not remove ${workspace}: ${error.message}`);
  }
}

async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return 0;
  }
  const options = parseOptions(argv, process.cwd());
  for (const { source } of options.include) {
    if (!fs.existsSync(source)) throw new Error(`File not found: ${source}`);
  }
  checkTools();
  for (const file of options.envFiles) process.loadEnvFile(file);

  // Native object paths repeat the source path, so the workspace has to stay short.
  const buildId = randomBytes(3).toString('hex');
  const parent =
    process.env.EAS_BUILD_WINDOWS_DIR ?? path.join(path.parse(os.homedir()).root, 'eb');
  const workspace = path.join(path.resolve(parent), buildId);
  fs.mkdirSync(workspace, { recursive: true });
  console.log(`Build workspace: ${workspace}`);

  // Ctrl+C reaches the child too. Stay alive to clean up after it.
  process.on('SIGINT', () => {});
  const child = spawn(
    process.execPath,
    [
      '--require',
      path.join(__dirname, '..', 'src', 'cli-preload.cjs'),
      require.resolve('eas-cli/bin/run'),
      'build',
      '--platform',
      'android',
      '--local',
      ...options.easArguments,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        EAS_NO_VCS: process.env.EAS_NO_VCS ?? '1',
        EAS_LOCAL_BUILD_PLUGIN_PATH: path.join(__dirname, '..', 'src', 'plugin.cjs'),
        EAS_LOCAL_BUILD_WORKINGDIR: workspace,
        EAS_BUILD_WINDOWS_INCLUDE: JSON.stringify(options.include),
        GRADLE_OPTS: gradleOptions({
          buildId,
          arch: options.arch,
          workers: options.workers,
          buildCache: options.buildCache,
          existing: process.env.GRADLE_OPTS,
          jvmargs: options.jvmargs ?? '-Xmx4g -XX:MaxMetaspaceSize=1g',
        }),
      },
    },
  );
  try {
    return await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (status) => resolve(status ?? 1));
    });
  } finally {
    stopGradleProcesses(buildId);
    if (options.keep) console.log(`Kept the build workspace: ${workspace}`);
    else removeWorkspace(workspace);
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error.message);
    process.exit(1);
  },
);
