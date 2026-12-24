const { spawnSync } = require('node:child_process');
const os = require('node:os');

// Gradle and Kotlin start background Java processes that can outlive a build and lock its files.
// Every one gets this property, so cleanup can find them without touching other builds.
const markerFor = (buildId) => `-Deas.build.windows=${buildId}`;

// Half the CPU threads, capped because every worker also needs memory.
function defaultWorkers(threads = os.availableParallelism()) {
  return Math.min(8, Math.max(2, Math.floor(threads / 2)));
}

function gradleOptions({ buildId, jvmargs, arch, workers, buildCache = true, existing = '' }) {
  const marker = markerFor(buildId);
  return [
    `-Dorg.gradle.workers.max=${workers ?? defaultWorkers()}`,
    `-Dorg.gradle.caching=${buildCache}`,
    arch && `-Dorg.gradle.project.reactNativeArchitectures=${arch}`,
    existing.trim(),
    `"-Dorg.gradle.jvmargs=${jvmargs} ${marker}"`,
    `-Dorg.gradle.project.kotlin.daemon.jvmargs=${marker}`,
  ]
    .filter(Boolean)
    .join(' ');
}

function stopGradleProcesses(buildId) {
  if (!/^[0-9a-f]+$/.test(buildId)) throw new Error('Expected a hexadecimal build ID.');
  const script = [
    `Get-CimInstance Win32_Process -Filter "Name='java.exe'"`,
    `Where-Object { $_.CommandLine -like '*${markerFor(buildId)}*' }`,
    'ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
  ].join(' | ');
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: 'ignore',
  });
}

module.exports = { defaultWorkers, gradleOptions, stopGradleProcesses };
