#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'CrewBot release package: %s\n' "$1" >&2
  exit 1
}

if (( $# > 1 )); then
  fail 'usage: package-linux.sh [output-directory]'
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(cd -- "$script_dir/.." && pwd)
crewbot_binary=${CREWBOT_BINARY:-"$repo_root/target/release/crewbot"}
[[ -f "$crewbot_binary" && -x "$crewbot_binary" ]] || fail "build the release binary first: cargo build --release --locked"

version=$(sed -n 's/^version = "\([^"]*\)"/\1/p' "$repo_root/Cargo.toml" | head -n 1)
[[ -n "$version" ]] || fail 'could not read the version from Cargo.toml.'
build_number=$(tr -d '\r\n' < "$repo_root/BUILD_NUMBER")
[[ "$build_number" =~ ^[0-9]+$ ]] || fail 'BUILD_NUMBER must contain a non-negative integer.'

expected_version="CrewBot $version (build $build_number)"
actual_version=$("$crewbot_binary" --version 2>/dev/null) || fail "could not read CrewBot's version from $crewbot_binary"
[[ "$actual_version" == "$expected_version" ]] \
  || fail "release binary is $actual_version, but the package would be labeled $expected_version. Rebuild it with cargo build --release --locked first."

case "$(uname -m)" in
  x86_64) arch=x86_64 ;;
  aarch64) arch=aarch64 ;;
  *) fail "unsupported build architecture: $(uname -m); supported: x86_64 and aarch64." ;;
esac

output_dir=${1:-"$repo_root/dist"}
mkdir -p -- "$output_dir"
output_dir=$(cd -- "$output_dir" && pwd)
bundle_name="crewbot-v${version}-build${build_number}-${arch}-linux"
archive="$output_dir/${bundle_name}.tar.gz"

stage_dir=$(mktemp -d "${TMPDIR:-/tmp}/crewbot-release.XXXXXXXX")
trap 'rm -rf -- "$stage_dir"' EXIT
bundle_dir="$stage_dir/$bundle_name"
mkdir -p -- "$bundle_dir"

install -m 0755 -- "$crewbot_binary" "$bundle_dir/crewbot"
install -m 0755 -- "$script_dir/install.sh" "$bundle_dir/install.sh"
install -m 0755 -- "$script_dir/uninstall.sh" "$bundle_dir/uninstall.sh"
install -m 0644 -- "$repo_root/icons/icon.png" "$bundle_dir/crewbot.png"
install -m 0644 -- "$repo_root/README.md" "$bundle_dir/README.md"
cat > "$bundle_dir/release-info" <<EOF
version=$version
build_number=$build_number
EOF
chmod 0644 "$bundle_dir/release-info"

tar -C "$stage_dir" -czf "$archive" "$bundle_name"
printf 'Created %s\n' "$archive"
printf 'Extract it, then run ./%s/install.sh from the extracted directory.\n' "$bundle_name"
