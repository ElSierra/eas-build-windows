const assert = require('node:assert/strict');
const { spawn: start } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mock, test } = require('node:test');

const { widenPlatformGuard } = require('../src/allow-windows.cjs');
const {
  defaultWorkers,
  gradleOptions,
  stopGradleProcesses,
} = require('../src/gradle-processes.cjs');
const { parseOptions } = require('../src/options.cjs');
const {
  assertSupportedJob,
  copyIncludedFiles,
  createSpawn,
  withWindowsPath,
} = require('../src/plugin.cjs');

const binDirectory = 'C:\\eb\\abc123\\bin';

function setup(afterUnpack) {
  const spawn = mock.fn(() => Promise.resolve());
  const tar = { x: mock.fn(() => Promise.resolve()) };
  return { spawn, tar, run: createSpawn({ spawn, tar, binDirectory, afterUnpack }) };
}

test('joins the EAS helper directory to PATH the Windows way', () => {
  const env = { PATH: `${binDirectory}:C:\\Windows;F:\\tools` };
  assert.equal(withWindowsPath(env, binDirectory).PATH, `${binDirectory};C:\\Windows;F:\\tools`);
  assert.equal(withWindowsPath({ PATH: 'C:\\Windows' }, binDirectory).PATH, 'C:\\Windows');
});

test('runs Gradle through gradlew.bat', () => {
  const { spawn, run } = setup();
  run('bash', ['-c', 'exec ./gradlew :app:assembleRelease --profile '], { cwd: 'C:\\app' });
  const [, args, options] = spawn.mock.calls[0].arguments;
  assert.equal(args.at(-1), '".\\gradlew.bat :app:assembleRelease --profile --no-daemon"');
  assert.equal(options.cwd, 'C:\\app');
  assert.equal(options.windowsVerbatimArguments, true);
});

test('unpacks the project without the tar and chmod programs', async () => {
  const afterUnpack = mock.fn();
  const { spawn, tar, run } = setup(afterUnpack);
  await run('tar', ['-C', 'C:\\out', '--strip-components', '1', '-zxf', 'C:\\project.tar.gz']);
  await run('chmod', ['-R', 'u+rwX', 'C:\\out']);
  const expected = { cwd: 'C:\\out', strip: 1, file: 'C:\\project.tar.gz' };
  assert.deepEqual(tar.x.mock.calls[0].arguments, [expected]);
  assert.deepEqual(afterUnpack.mock.calls[0].arguments, ['C:\\out']);
  assert.equal(spawn.mock.callCount(), 0);
});

test('runs other programs unchanged and refuses unknown bash commands', async () => {
  const { spawn, run } = setup();
  run('bun', ['install'], { cwd: 'C:\\app' });
  assert.deepEqual(spawn.mock.calls[0].arguments, ['bun', ['install'], { cwd: 'C:\\app' }]);
  await assert.rejects(run('bash', ['-c', 'echo hi']), /unsupported Unix command/);
});

test('refuses jobs that need bash steps', () => {
  assert.doesNotThrow(() => assertSupportedJob({ mode: 'build', hooks: {} }));
  assert.throws(() => assertSupportedJob({ mode: 'custom' }), /custom/);
  assert.throws(() => assertSupportedJob({ hooks: { after_checkout: [{ run: 'ls' }] } }), /hooks/);
});

test('refuses an EAS version with a different platform check', () => {
  const guard = "if (!['linux', 'darwin'].includes(process.platform)) {}";
  assert.match(widenPlatformGuard(guard, 'a.js'), /'win32'/);
  assert.throws(() => widenPlatformGuard('', 'a.js'), /not supported/);
});

test('the pinned EAS packages still contain the platform check', () => {
  const plugin = path.dirname(require.resolve('eas-cli-local-build-plugin/package.json'));
  const cli = path.dirname(require.resolve('eas-cli/package.json'));
  for (const file of [
    path.join(plugin, 'dist/checkRuntime.js'),
    path.join(cli, 'build/commands/build/index.js'),
  ]) {
    assert.doesNotThrow(() => widenPlatformGuard(fs.readFileSync(file, 'utf8'), file));
  }
});

test('separates its own options from the eas build options', () => {
  const args = [
    '--profile',
    'preview',
    '--include',
    'config\\a.json',
    '--keep',
    '--output',
    'a.apk',
  ];
  const options = parseOptions(args, 'C:\\app');
  assert.deepEqual(options.easArguments, ['--profile', 'preview', '--output', 'a.apk']);
  assert.deepEqual(options.include, [
    { source: 'C:\\app\\config\\a.json', target: 'config\\a.json' },
  ]);
  assert.equal(options.keep, true);
  assert.throws(() => parseOptions(['--platform', 'ios'], 'C:\\app'), /local Android builds/);
  assert.throws(() => parseOptions(['--include', '..\\secret'], 'C:\\app'), /inside the project/);
  assert.throws(() => parseOptions(['--jvmargs'], 'C:\\app'), /needs a value/);
});

test('passes speed options to Gradle', () => {
  const args = ['--arch', 'arm64-v8a,x86_64', '--workers', '6', '--no-build-cache'];
  const { arch, workers, buildCache } = parseOptions(args, 'C:\\app');
  const options = gradleOptions({
    buildId: 'abc123',
    jvmargs: '-Xmx4g',
    arch,
    workers,
    buildCache,
  });
  assert.match(options, /reactNativeArchitectures=arm64-v8a,x86_64 /);
  assert.match(options, /workers\.max=6 /);
  assert.match(options, /caching=false /);
  assert.deepEqual([2, 4, 12, 28].map(defaultWorkers), [2, 2, 6, 8]);
  assert.throws(() => parseOptions(['--arch', 'arm64'], 'C:\\app'), /comma-separated/);
  assert.throws(() => parseOptions(['--workers', '0'], 'C:\\app'), /whole number/);
});

test('copies included files to the same place in the build copy', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eas-build-windows-'));
  try {
    const source = path.join(root, 'a.json');
    fs.writeFileSync(source, '{}');
    copyIncludedFiles([{ source, target: 'config/a.json' }], path.join(root, 'build'));
    assert.equal(fs.readFileSync(path.join(root, 'build/config/a.json'), 'utf8'), '{}');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('stops only the Java processes of its own build', { timeout: 60_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eas-build-windows-'));
  const source = path.join(root, 'Wait.java');
  fs.writeFileSync(
    source,
    'class Wait { public static void main(String[] a) throws Exception { Thread.sleep(50000); } }',
  );
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  const mine = start(java, ['-Deas.build.windows=aaa111', source]);
  const other = start(java, ['-Deas.build.windows=bbb222', source]);
  try {
    await Promise.all([mine, other].map((child) => new Promise((ok) => child.once('spawn', ok))));
    const stopped = new Promise((ok) => mine.once('exit', ok));
    stopGradleProcesses('aaa111');
    await stopped;
    assert.equal(other.exitCode, null);
    assert.equal(other.signalCode, null);
  } finally {
    other.kill();
    mine.kill();
    await new Promise((ok) =>
      (other.exitCode ?? other.signalCode) ? ok() : other.once('exit', ok),
    );
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('marks Gradle and Kotlin processes with the build ID', () => {
  const options = gradleOptions({ buildId: 'abc123', jvmargs: '-Xmx4g', existing: '-Dfoo=bar' });
  assert.match(options, /"-Dorg\.gradle\.jvmargs=-Xmx4g -Deas\.build\.windows=abc123"/);
  assert.match(options, /kotlin\.daemon\.jvmargs=-Deas\.build\.windows=abc123/);
  assert.match(options, /-Dfoo=bar/);
  assert.throws(() => stopGradleProcesses("'; calc"), /hexadecimal/);
});
