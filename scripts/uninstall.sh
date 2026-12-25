#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'CrewBot uninstall: %s\n' "$1" >&2
  exit 1
}

if (( EUID == 0 )); then
  fail 'run this as your normal user, without sudo.'
fi

: "${HOME:?HOME must be set}"

CREWBOT_PREFIX=${CREWBOT_PREFIX:-"$HOME/.local"}
XDG_DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
export XDG_DATA_HOME

case "$CREWBOT_PREFIX" in
  /*) ;;
  *) fail 'CREWBOT_PREFIX must be an absolute path.' ;;
esac
case "$XDG_DATA_HOME" in
  /*) ;;
  *) fail 'XDG_DATA_HOME must be an absolute path.' ;;
esac

while [[ "$CREWBOT_PREFIX" == */ && "$CREWBOT_PREFIX" != / ]]; do
  CREWBOT_PREFIX=${CREWBOT_PREFIX%/}
done
[[ "$CREWBOT_PREFIX" != / ]] || fail 'CREWBOT_PREFIX cannot be the filesystem root.'

desktop_dir=''
if command -v xdg-user-dir >/dev/null 2>&1; then
  desktop_dir=$(xdg-user-dir DESKTOP 2>/dev/null || true)
fi
if [[ -z "$desktop_dir" && -d "$HOME/Desktop" ]]; then
  desktop_dir="$HOME/Desktop"
fi

paths=(
  "$CREWBOT_PREFIX/bin/crewbot"
  "$XDG_DATA_HOME/applications/crewbot.desktop"
  "$XDG_DATA_HOME/icons/hicolor/512x512/apps/crewbot.png"
)
if [[ "$desktop_dir" == /* && -d "$desktop_dir" && -f "$desktop_dir/crewbot.desktop" ]] \
  && grep -Fqx "Name=CrewBot" "$desktop_dir/crewbot.desktop" \
  && grep -Fqx "TryExec=$CREWBOT_PREFIX/bin/crewbot" "$desktop_dir/crewbot.desktop"; then
  paths+=("$desktop_dir/crewbot.desktop")
fi

desktop_file="$XDG_DATA_HOME/applications/crewbot.desktop"
xdg_menu_safe=1
if [[ "$HOME$XDG_DATA_HOME" == *[[:space:]]* ]]; then
  xdg_menu_safe=0
fi
if command -v xdg-desktop-menu >/dev/null 2>&1 && [[ -f "$desktop_file" ]] && (( xdg_menu_safe )); then
  if ! xdg-desktop-menu uninstall --mode user "$desktop_file" >/dev/null 2>&1; then
    printf 'CrewBot uninstall: warning: XDG menu unregistration failed.\n' >&2
  fi
fi

removed=0

for path in "${paths[@]}"; do
  if [[ -e "$path" || -L "$path" ]]; then
    rm -f -- "$path"
    printf 'Removed %s\n' "$path"
    removed=$((removed + 1))
  fi
done

if (( removed == 0 )); then
  printf 'CrewBot application files were already absent.\n'
fi

icon_theme_dir="$XDG_DATA_HOME/icons/hicolor"
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  if ! gtk-update-icon-cache --force --ignore-theme-index "$icon_theme_dir" >/dev/null 2>&1; then
    printf 'CrewBot uninstall: warning: icon cache refresh failed.\n' >&2
  fi
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  if ! update-desktop-database "$XDG_DATA_HOME/applications" >/dev/null 2>&1; then
    printf 'CrewBot uninstall: warning: desktop database refresh failed.\n' >&2
  fi
fi
if command -v kbuildsycoca6 >/dev/null 2>&1; then
  if ! kbuildsycoca6 --noincremental >/dev/null 2>&1; then
    printf 'CrewBot uninstall: warning: KDE application cache refresh failed.\n' >&2
  fi
elif command -v kbuildsycoca5 >/dev/null 2>&1; then
  if ! kbuildsycoca5 --noincremental >/dev/null 2>&1; then
    printf 'CrewBot uninstall: warning: KDE application cache refresh failed.\n' >&2
  fi
fi

printf 'CrewBot configuration, credentials, and chat data were left untouched.\n'
