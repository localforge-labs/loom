# CrewBot versioning

Every CrewBot addition or fix that is prepared for installation gets a new semantic version and a higher build number. Use the patch level for a normal fix or addition, the minor level for a larger compatible release, and the major level for a breaking release.

Before building each updated install, run one of:

```sh
python3 scripts/bump-version.py patch
python3 scripts/bump-version.py minor
python3 scripts/bump-version.py major
```

The command updates `Cargo.toml`, the UI package and lockfile, Tauri metadata, and `BUILD_NUMBER` together. `Cargo.toml` is the canonical version; the build number increases independently and never resets when the version changes.

The installed version is shown in **Settings → About CrewBot** and printed by `crewbot --version`. The read-only app info endpoint and CrewBot MCP app info include the same version and build number. Linux release archives include both in their filename, and the installer prints the installed identifier.

## Version tags and GitHub releases

Use an annotated tag in the form `v<version>` for each release. For example, CrewBot 0.2.42 (build 47) uses `v0.2.42`. Pushing the tag starts the release job in `.github/workflows/ci.yml`; it publishes the Linux archive only after the UI build, Rust formatting, checks, tests, and packaging succeed. Install from the included `install.sh` rather than downloading the executable on its own.

An already-running CrewBot process keeps its loaded build until it is restarted. Replacing the installed executable does not change the version shown by that process.
