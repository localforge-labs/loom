#!/usr/bin/env python3
"""Increment CrewBot's release version and build number together."""

import json
import re
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in {"patch", "minor", "major"}:
        print("Usage: scripts/bump-version.py [patch|minor|major]", file=sys.stderr)
        return 2

    root = Path(__file__).resolve().parents[1]
    cargo_file = root / "Cargo.toml"
    cargo = cargo_file.read_text()
    match = re.search(r'(?m)^version = "(\d+)\.(\d+)\.(\d+)"$', cargo)
    if not match:
        print("Could not read the CrewBot package version from Cargo.toml.", file=sys.stderr)
        return 1

    major, minor, patch = map(int, match.groups())
    if sys.argv[1] == "major":
        major, minor, patch = major + 1, 0, 0
    elif sys.argv[1] == "minor":
        major, minor, patch = major, minor + 1, 0
    else:
        major, minor, patch = major, minor, patch + 1
    version = f"{major}.{minor}.{patch}"

    build_file = root / "BUILD_NUMBER"
    try:
        build_number = int(build_file.read_text().strip()) + 1
    except (OSError, ValueError):
        print("BUILD_NUMBER must contain a non-negative integer.", file=sys.stderr)
        return 1

    lock_file = root / "Cargo.lock"
    try:
        lock = lock_file.read_text()
    except OSError:
        print("Could not read Cargo.lock.", file=sys.stderr)
        return 1
    lock_match = re.search(
        r'(?m)(^\[\[package\]\]\nname = "crewbot"\nversion = ")[^\"]+("$)',
        lock,
    )
    if not lock_match:
        print("Could not find CrewBot's package entry in Cargo.lock.", file=sys.stderr)
        return 1
    lock = (
        lock[: lock_match.start()]
        + f"{lock_match.group(1)}{version}{lock_match.group(2)}"
        + lock[lock_match.end() :]
    )

    cargo = cargo[: match.start()] + f'version = "{version}"' + cargo[match.end() :]
    json_updates: list[tuple[Path, str]] = []
    for relative_path in ("tauri.conf.json", "ui/package.json", "ui/package-lock.json"):
        path = root / relative_path
        data = json.loads(path.read_text())
        data["version"] = version
        if relative_path.endswith("package-lock.json"):
            data["packages"][""]["version"] = version
        json_updates.append((path, json.dumps(data, indent=2, ensure_ascii=False) + "\n"))

    # Validate and prepare every file before writing any of them.
    cargo_file.write_text(cargo)
    build_file.write_text(f"{build_number}\n")
    lock_file.write_text(lock)
    for path, contents in json_updates:
        path.write_text(contents)

    print(f"CrewBot {version}, build {build_number}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
