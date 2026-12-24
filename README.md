# eas-build-windows

Run `eas build --local` for Android on Windows, without WSL.

This is an unofficial tool. It is not made or supported by Expo.

## Why this exists

`eas build --local` builds your app on your own computer with the same `eas.json` profiles as the
cloud service. On Windows it stops straight away:

```text
Unsupported platform, macOS or Linux is required to build apps for Android
```

The usual answer is WSL. That works, but it means keeping a second copy of Node.js, the JDK, the
Android SDK and your dependencies inside Linux, on a computer that can already build Android apps.

Android builds don't need Linux. Gradle, the Android SDK and Expo's prebuild step all run on
Windows. Only a few small parts of the EAS tools assume Unix, so this tool replaces those parts and
leaves the rest to Expo's own packages.

You could also run `expo prebuild` and `gradlew assembleRelease` yourself. Use this tool when you
want your EAS profiles, environment variables, credentials and runtime version checks applied too.

## Requirements

- Windows 10 or 11
- Node.js 22.13 or newer
- JDK 17 or newer, with `JAVA_HOME` set. React Native projects normally expect 17.
- The Android SDK, with `ANDROID_HOME` set
- An Expo account, signed in with `npx eas-cli login`
- A project that is already set up for EAS Build

[Long paths](https://learn.microsoft.com/windows/win32/fileio/maximum-file-path-limitation) should be
enabled in Windows, because native React Native builds create very long file paths.

## Install

It isn't published to npm. Clone it and install the pinned dependencies:

```powershell
git clone https://github.com/ElSierra/eas-build-windows.git
cd eas-build-windows
npm ci --ignore-scripts
npm link
```

## Use

Run it from your app's folder:

```powershell
eas-build-windows --profile preview --output app.apk
```

It adds `--platform android --local` for you. Other options go to `eas build`.

| Option | What it does |
| --- | --- |
| `--env-file <file>` | Loads environment variables before the build. Repeatable. |
| `--include <file>` | Adds a Git-ignored project file to the build copy. Repeatable. |
| `--arch <list>` | Builds only these CPU types, such as `arm64-v8a`. Default: your app's own setting. |
| `--workers <n>` | Sets the number of Gradle workers. Default: half the CPU threads, up to 8. |
| `--no-build-cache` | Stops Gradle reusing compiled code from earlier builds. |
| `--jvmargs <args>` | Sets Gradle's JVM arguments. Default: `-Xmx4g -XX:MaxMetaspaceSize=1g` |
| `--keep` | Keeps the build workspace for debugging. |

For example, if Git ignores your Firebase file and local settings:

```powershell
eas-build-windows --profile preview --env-file .env.local --include google-services.json
```

EAS leaves ignored files out of the build. If your app config uses one, leaving it out can also fail
the build with a "Runtime version mismatch" error, and `--include` fixes that.

## Speed

Native C++ code is compiled once for each CPU type, so the quickest gain is to build only the one you
need. Current phones use `arm64-v8a`. An app built only for that can crash on launch in an x86
emulator, which needs `x86_64`:

```powershell
eas-build-windows --profile preview --arch arm64-v8a
```

Gradle's build cache is on, so Kotlin and Java code that hasn't changed is reused. C++ code is still
compiled every time, because each build starts in a new folder.

For one Expo SDK 58 app on a Core i7-14700HX:

| Build | Total time |
| --- | --- |
| All four CPU types, no cache | 31 minutes |
| `arm64-v8a`, no cache | 14 minutes |
| `arm64-v8a`, with a filled cache | 8 minutes |

## How it works

EAS CLI lets you replace its local builder with `EAS_LOCAL_BUILD_PLUGIN_PATH`. This tool points that
at a small adapter, which loads Expo's official `eas-cli-local-build-plugin` and changes these parts
in memory:

| EAS expects | On Windows |
| --- | --- |
| Linux or macOS, checked in the CLI and in the plugin | Windows is allowed too |
| `bash -c "./gradlew ..."` | `gradlew.bat ...` |
| The `tar` program | The `tar` npm package that the plugin already uses |
| `chmod` after unpacking | Skipped, because Windows has no Unix permission bits |
| `PATH` entries joined with `:` | Joined with `;` |
| The bash `set-env` helper for build hooks | A Node.js version |

Expo's packages are installed from npm and are never modified on disk or copied into this
repository. They have their own licences.

Builds run in a short folder such as `C:\eb\a1b2c3`, which is removed afterwards. Set
`EAS_BUILD_WINDOWS_DIR` to use another parent folder. Gradle and Kotlin can leave background
processes that lock those files, so each build tags its own and stops only those.

## Limits

- Android only. iOS builds need macOS.
- EAS custom builds and job hooks are refused, because their steps run in bash. The
  `eas-build-*` scripts in `package.json` do run, in the Windows shell.
- It works with EAS 28.5.0 only, which is why both packages are pinned. It relies on internal code
  that Expo can change at any time, and it stops with an error if the platform check looks different.
- By default it sets `EAS_NO_VCS=1`, so uncommitted changes are included in the build.
- It sets Gradle's `kotlin.daemon.jvmargs`, which overrides that value in your `gradle.properties`.
- It has been tested with one app: Expo SDK 58, Bun, an APK signed with the debug key, on Windows 11.
  npm, pnpm, Yarn, monorepos, app bundles and EAS-managed signing keys are untested.

## Updating EAS

Change both versions in `package.json` to the same number, run `npm install --ignore-scripts`, then
`npm test`, and finish with a real build.

## Licence

[MIT](LICENSE). This covers the code in this repository, not the Expo packages it installs.
