#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'Loom install: %s\n' "$1" >&2
  exit 1
}

if (( EUID == 0 )); then
  fail 'run this as your normal user, without sudo.'
fi

: "${HOME:?HOME must be set}"

LOOM_PREFIX=${LOOM_PREFIX:-"$HOME/.local"}
XDG_DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
export XDG_DATA_HOME

case "$LOOM_PREFIX" in
  /*) ;;
  *) fail 'LOOM_PREFIX must be an absolute path.' ;;
esac
case "$XDG_DATA_HOME" in
  /*) ;;
  *) fail 'XDG_DATA_HOME must be an absolute path.' ;;
esac

while [[ "$LOOM_PREFIX" == */ && "$LOOM_PREFIX" != / ]]; do
  LOOM_PREFIX=${LOOM_PREFIX%/}
done
[[ "$LOOM_PREFIX" != / ]] || fail 'LOOM_PREFIX cannot be the filesystem root.'

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(cd -- "$script_dir/.." && pwd)

if (( $# > 1 )); then
  fail 'usage: install.sh [path-to-loom-binary]'
fi

if (( $# == 1 )); then
  loom_binary=$1
elif [[ -x "$script_dir/loom" ]]; then
  # Release archives put the binary next to this script.
  loom_binary="$script_dir/loom"
elif [[ -f "$repo_root/Cargo.toml" && -f "$repo_root/ui/package-lock.json" ]]; then
  # A source checkout must install the freshly built UI and Rust binary.
  # Reusing target/release/loom can silently install an older app that happens
  # to share the same version and build number as the current source.
  command -v npm >/dev/null 2>&1 || fail 'npm is required to build Loom from this source checkout.'
  command -v cargo >/dev/null 2>&1 || fail 'Cargo is required to build Loom from this source checkout.'
  printf 'Building Loom from this checkout before installing it…\n'
  npm --prefix "$repo_root/ui" ci
  npm --prefix "$repo_root/ui" run build
  cargo build --release --locked --manifest-path "$repo_root/Cargo.toml"
  loom_binary="$repo_root/target/release/loom"
else
  fail "no Loom binary found; run this from a Loom source checkout, use a release archive, or pass a binary path."
fi

[[ -f "$loom_binary" && -x "$loom_binary" ]] || fail "binary is missing or not executable: $loom_binary"

loom_version=$("$loom_binary" --version 2>/dev/null) || fail "could not read Loom's version from: $loom_binary"
[[ "$loom_version" =~ ^Loom[[:space:]][0-9]+\.[0-9]+\.[0-9]+[[:space:]]\(build[[:space:]][0-9]+\)$ ]] \
  || fail "the selected executable is not a Loom release: $loom_version"

expected_version=''
expected_build=''
if [[ -f "$script_dir/release-info" ]]; then
  expected_version=$(sed -n 's/^version=//p' "$script_dir/release-info")
  expected_build=$(sed -n 's/^build_number=//p' "$script_dir/release-info")
elif [[ -f "$repo_root/Cargo.toml" && -f "$repo_root/BUILD_NUMBER" ]]; then
  expected_version=$(sed -n 's/^version = "\([^"]*\)"/\1/p' "$repo_root/Cargo.toml" | head -n 1)
  expected_build=$(tr -d '\r\n' < "$repo_root/BUILD_NUMBER")
fi

if [[ -n "$expected_version" || -n "$expected_build" ]]; then
  [[ "$expected_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$expected_build" =~ ^[0-9]+$ ]] \
    || fail 'release version metadata is missing or invalid.'
  expected_loom_version="Loom $expected_version (build $expected_build)"
  [[ "$loom_version" == "$expected_loom_version" ]] \
    || fail "selected binary is $loom_version, but this installer expects $expected_loom_version. Rebuild or download the matching release."
fi

if [[ -f "$script_dir/loom.png" ]]; then
  loom_icon="$script_dir/loom.png"
elif [[ -f "$repo_root/icons/icon.png" ]]; then
  loom_icon="$repo_root/icons/icon.png"
else
  fail 'could not find loom.png or icons/icon.png beside the installer.'
fi

bin_dir="$LOOM_PREFIX/bin"
applications_dir="$XDG_DATA_HOME/applications"
icon_dir="$XDG_DATA_HOME/icons/hicolor/512x512/apps"
desktop_file="$applications_dir/loom.desktop"
icon_file="$icon_dir/loom.png"
icon_theme_dir="$XDG_DATA_HOME/icons/hicolor"

mkdir -p -- "$bin_dir" "$applications_dir" "$icon_dir"
if [[ ! ( "$loom_binary" -ef "$bin_dir/loom" ) ]]; then
  install_tmp=$(mktemp "$bin_dir/.loom.install.XXXXXXXX")
  trap 'rm -f -- "$install_tmp"' EXIT
  install -m 0755 -- "$loom_binary" "$install_tmp"
  copied_version=$("$install_tmp" --version 2>/dev/null) || fail 'could not verify the copied Loom executable.'
  [[ "$copied_version" == "$loom_version" ]] || fail "copied executable reports $copied_version; expected $loom_version."
  mv -f -- "$install_tmp" "$bin_dir/loom"
  trap - EXIT
fi
install -m 0644 -- "$loom_icon" "$icon_file"

# Quote the installed executable path for the desktop entry.
desktop_quote() {
  printf '"'
  printf '%s' "$1" | sed \
    -e 's/\\/\\\\/g' \
    -e 's/"/\\"/g' \
    -e 's/\$/\\$/g' \
    -e 's/`/\\`/g'
  printf '"'
}

quoted_exec=$(desktop_quote "$bin_dir/loom")
desktop_tmp=$(mktemp "$applications_dir/.loom.desktop.XXXXXXXX")
menu_stage=''
desktop_menu_pending_update=0
cleanup_install() {
  [[ -z "$desktop_tmp" ]] || rm -f -- "$desktop_tmp"
  [[ -z "$menu_stage" ]] || rm -rf -- "$menu_stage"
}
trap cleanup_install EXIT
# TryExec is one executable path, not an Exec command line, so it must not be quoted.
cat > "$desktop_tmp" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Loom
Comment=Local-first desktop workspace for AI chats, Yarns, and teams
Exec=$quoted_exec
TryExec=$bin_dir/loom
DBusActivatable=false
Icon=loom
Terminal=false
Categories=Utility;
StartupNotify=true
EOF
chmod 0644 "$desktop_tmp"

# Register the menu entry through XDG when available so the desktop environment
# gets a proper menu update. Some xdg-utils versions split paths containing spaces.
xdg_menu_safe=1
if [[ "$HOME$XDG_DATA_HOME" == *[[:space:]]* ]]; then
  xdg_menu_safe=0
fi
if command -v xdg-desktop-menu >/dev/null 2>&1 && (( xdg_menu_safe )); then
  menu_stage=$(mktemp -d "${TMPDIR:-/tmp}/loom-menu.XXXXXXXX")
  install -m 0644 -- "$desktop_tmp" "$menu_stage/loom.desktop"
  if xdg-desktop-menu install --mode user --noupdate --novendor "$menu_stage/loom.desktop" >/dev/null 2>&1; then
    desktop_menu_pending_update=1
  else
    printf 'Loom install: warning: XDG menu registration failed; writing the launcher directly.\n' >&2
    install -m 0644 -- "$desktop_tmp" "$desktop_file"
  fi
else
  if command -v xdg-desktop-menu >/dev/null 2>&1; then
    printf 'Loom install: warning: skipping XDG menu helper because a data path contains spaces.\n' >&2
  fi
  install -m 0644 -- "$desktop_tmp" "$desktop_file"
fi

# A menu launcher is not a desktop shortcut. Add one to the configured Desktop
# folder when it exists, and mark it trusted on desktops that support GIO metadata.
desktop_dir=''
if command -v xdg-user-dir >/dev/null 2>&1; then
  desktop_dir=$(xdg-user-dir DESKTOP 2>/dev/null || true)
fi
if [[ -z "$desktop_dir" && -d "$HOME/Desktop" ]]; then
  desktop_dir="$HOME/Desktop"
fi
desktop_shortcut=''
if [[ "$desktop_dir" == /* && -d "$desktop_dir" ]]; then
  desktop_shortcut="$desktop_dir/loom.desktop"
  if [[ -w "$desktop_dir" ]]; then
    if install -m 0755 -- "$desktop_tmp" "$desktop_shortcut"; then
      if command -v gio >/dev/null 2>&1 && ! gio set "$desktop_shortcut" metadata::trusted true >/dev/null 2>&1; then
        printf 'Loom install: warning: could not mark the desktop shortcut as trusted.\n' >&2
      fi
    else
      printf 'Loom install: warning: could not write the desktop shortcut to %s.\n' "$desktop_dir" >&2
      desktop_shortcut=''
    fi
  else
    printf 'Loom install: warning: cannot write a desktop shortcut to %s.\n' "$desktop_dir" >&2
    desktop_shortcut=''
  fi
fi

# Force refreshes only after the executable, icon, and launchers are all in place.
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  if ! gtk-update-icon-cache --force --ignore-theme-index "$icon_theme_dir" >/dev/null 2>&1; then
    printf 'Loom install: warning: icon cache refresh failed.\n' >&2
  fi
fi

if (( desktop_menu_pending_update )); then
  if ! xdg-desktop-menu forceupdate --mode user >/dev/null 2>&1; then
    printf 'Loom install: warning: application menu refresh failed.\n' >&2
  fi
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  if ! update-desktop-database "$applications_dir" >/dev/null 2>&1; then
    printf 'Loom install: warning: desktop database refresh failed.\n' >&2
  fi
fi

# KDE keeps a separate application-menu cache. Force a rebuild after each install.
if command -v kbuildsycoca6 >/dev/null 2>&1; then
  if ! kbuildsycoca6 --noincremental >/dev/null 2>&1; then
    printf 'Loom install: warning: KDE application cache refresh failed.\n' >&2
  fi
elif command -v kbuildsycoca5 >/dev/null 2>&1; then
  if ! kbuildsycoca5 --noincremental >/dev/null 2>&1; then
    printf 'Loom install: warning: KDE application cache refresh failed.\n' >&2
  fi
fi

installed_version=$("$bin_dir/loom" --version 2>/dev/null) || fail 'installed executable could not be run.'
[[ "$installed_version" == "$loom_version" ]] || fail "installed executable reports $installed_version; expected $loom_version."
[[ -s "$desktop_file" ]] || fail 'application launcher was not created.'
grep -Fqx "Exec=$quoted_exec" "$desktop_file" || fail 'application launcher does not point to the installed executable.'
[[ -s "$icon_file" ]] || fail 'application icon was not installed.'
if [[ -n "$desktop_shortcut" ]]; then
  [[ -x "$desktop_shortcut" ]] || fail 'desktop shortcut is not executable.'
  grep -Fqx "Exec=$quoted_exec" "$desktop_shortcut" || fail 'desktop shortcut does not point to the installed executable.'
fi

printf 'Installed %s for this user.\n' "$installed_version"
printf '  Command: %s\n' "$bin_dir/loom"
printf '  Launcher: %s\n' "$desktop_file"
if [[ -n "$desktop_shortcut" ]]; then
  printf '  Desktop icon: %s\n' "$desktop_shortcut"
fi
printf 'Run it from a terminal with "%s".\n' "$bin_dir/loom"
