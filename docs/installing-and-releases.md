# Installation and Linux releases

## Install a local build

From a source checkout, the installer rebuilds the UI and optimized Rust binary before copying Loom into place:

```bash
./scripts/install.sh
```

The installer can also take an explicit executable path. This skips the source build and checks the selected binary against the source or release metadata:

```bash
./scripts/install.sh /path/to/loom
```

By default, the executable goes to `~/.local/bin/loom`, the application launcher goes under `~/.local/share/applications`, and the icon goes under `~/.local/share/icons`. When the configured Desktop folder exists, the installer also adds a `loom.desktop` shortcut there and marks it trusted where GIO metadata is supported. Set `LOOM_PREFIX` to change the executable's prefix and `XDG_DATA_HOME` to change the launcher and icon base. Run the installer without `sudo`.

After writing the executable, launcher, shortcut, and icon, the installer verifies the installed version and refreshes the icon and supported desktop-menu caches. It prints the exact paths so you can find Loom in the application menu or on the desktop.

To uninstall, use the same `LOOM_PREFIX` and `XDG_DATA_HOME` values used during installation:

```bash
./scripts/uninstall.sh
```

Uninstall removes Loom's executable, application launcher, desktop shortcut, and icon, then refreshes the available desktop caches. It leaves configuration, provider credentials, account sign-in state, and chat data untouched.

## Create a Linux release archive

After building Loom, create a versioned `.tar.gz` archive for the current machine's architecture:

```bash
./scripts/package-linux.sh
```

The archive is written to `dist/` by default. Pass an output directory to place it elsewhere. It contains the `loom` executable, icon, README, `release-info`, `install.sh`, and `uninstall.sh`. Before packaging, the script checks that the executable's embedded version and build number match the source metadata. The installer checks that same manifest before changing the installation, so a stale binary cannot be shipped under a newer release name. It registers the application launcher, adds a desktop shortcut when a Desktop folder is available, and force-refreshes the icon and supported application-menu caches.

A release user extracts the archive, enters its directory, then runs:

```bash
./install.sh
```

## Check for and install updates

The desktop app checks the latest stable GitHub release when Loom starts. If a newer Linux archive is available for the current CPU architecture, Loom downloads it in the background and verifies its published SHA-256 digest and embedded release version before using it. On the default `~/.local/bin/loom` install, Loom atomically replaces the executable after verification. The running process keeps working; close and reopen Loom later, or choose **Restart Loom now** in Settings → Overview to start the new version immediately.

Use **Check for updates** in Settings → Overview to run the check manually. Source builds and installs made with a custom `LOOM_PREFIX` are not replaced automatically; Loom shows the release link so those installs can be updated with the release archive and installer. Update downloads are stored in Loom's data directory until verification and installation finish.

The packaged binary uses the system WebKitGTK 4.1 runtime on Linux. Users need the matching runtime package from their distribution; build prerequisites are listed in [Getting started](getting-started.md). The package script creates an archive but does not publish it by itself. To publish a release, bump Loom's version and build number, then push a tag named `v<version>` such as `v0.2.42`. The GitHub Actions workflow runs the UI build, Rust checks and tests, release build, and package step before publishing the archive as a GitHub release. The initial release uses tag `v0.2.42` and provides the x86_64 Linux archive.

## Linux release recommendation

For Loom's first public Linux builds, ship one user-level tarball per supported CPU architecture and use the included install/uninstall scripts. This is the smallest release process to maintain while Loom is in early testing: it avoids root access and package repository setup, and it keeps application files separate from user data.

Do not make AppImage the only Linux option yet. Tauri supports `.deb`, `.rpm`, and AppImage bundles, but its AppImage guidance still requires building against the oldest supported system that provides WebKitGTK 4.1. That makes runtime and distribution compatibility something to test explicitly. If users ask for package-manager integration, add native `.deb` and `.rpm` packages next; consider AppImage as an additional option after testing its supported distro baseline. See the [Tauri Linux distribution guide](https://v2.tauri.app/distribute/) and [AppImage build notes](https://v2.tauri.app/distribute/appimage/).
