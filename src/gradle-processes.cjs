const { spawnSync } = require('node:child_process');

// Gradle and Kotlin start background Java processes that can outlive a build and lock its files.
// Every one gets this property, so cleanup can find them without touching other builds.
const markerFor = (buildId) => `-Deas.build.windows=${buildId}`;

function gradleOptions({ buildId, jvmargs, existing = '' }) {
  const marker = markerFor(buildId);
  return [
    '-Dorg.gradle.workers.max=4',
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

module.exports = { gradleOptions, stopGradleProcesses };
