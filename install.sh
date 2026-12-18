#!/usr/bin/env bash
# Installs or updates Review Coach and opens it in the browser.
#   curl -fsSL https://raw.githubusercontent.com/oleksii-dukhovenko/review-coach/master/install.sh | bash
set -euo pipefail

REPO_URL="https://github.com/oleksii-dukhovenko/review-coach.git"
INSTALL_DIR="${REVIEW_COACH_DIR:-$HOME/review-coach}"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
ask() { local reply; read -r -p "$1" reply </dev/tty; printf '%s' "$reply"; }

need() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing $1. Install it first: $2"
}

check_tools() {
  need git "https://git-scm.com/downloads"
  need docker "https://docs.docker.com/get-docker/"
  need gh "https://cli.github.com"
  need claude "npm install -g @anthropic-ai/claude-code"
  docker info >/dev/null 2>&1 || fail "Docker is installed but not running. Start Docker, then run this again."
}

log_in_to_github() {
  gh auth status >/dev/null 2>&1 && return
  say "Log in to GitHub:"
  gh auth login </dev/tty
}

get_code() {
  if [ -d "$INSTALL_DIR/.git" ]; then
    say "Updating $INSTALL_DIR"
    git -C "$INSTALL_DIR" pull --ff-only --quiet \
      || fail "Could not update $INSTALL_DIR: it has local changes, or its branch moved. See: cd $INSTALL_DIR && git status"
  else
    say "Downloading to $INSTALL_DIR"
    git clone --quiet "$REPO_URL" "$INSTALL_DIR"
  fi
}

# Sets KEY=value in .env, replacing any old value.
set_env() {
  local key="$1" value="$2" file="$INSTALL_DIR/.env"
  grep -v "^${key}=" "$file" > "$file.tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$file.tmp"
  mv "$file.tmp" "$file"
}

env_value() {
  grep "^$1=" "$INSTALL_DIR/.env" 2>/dev/null | head -1 | cut -d= -f2- || true
}

write_settings() {
  [ -f "$INSTALL_DIR/.env" ] || cp "$INSTALL_DIR/.env.example" "$INSTALL_DIR/.env"
  set_env GH_TOKEN "$(gh auth token)"
  if [ -z "$(env_value CLAUDE_CODE_OAUTH_TOKEN)" ]; then
    say "Review Coach needs a Claude token. A browser opens; log in, then copy the token it prints."
    claude setup-token </dev/tty || true
    set_env CLAUDE_CODE_OAUTH_TOKEN "$(ask 'Paste the token here: ')"
    set_env REVIEW_COACH_ABOUT_ME "$(ask 'One line about you, e.g. "Sam, backend dev, new to Flutter" (Enter to skip): ')"
  fi
  [ -n "$(env_value CLAUDE_CODE_OAUTH_TOKEN)" ] || fail "No Claude token. Run this again and paste it."
}

OVERRIDE_HEADER="# Written by install.sh on every run; edits here are lost."

# Prints one read-only mount when the file or folder exists on this computer.
mount_line() {
  [ ! -e "$1" ] || printf '      - "%s:%s:ro"\n' "$1" "$2"
}

personal_mounts() {
  mount_line "$HOME/.claude/CLAUDE.md" /host/CLAUDE.md
  mount_line "$HOME/AGENTS.md" /host/AGENTS.md
  mount_line "$HOME/.config/review-coach/profile.md" /host/profile.md
  mount_line "$HOME/.local/share/agent-desk" /host/agent-desk
}

# True for a compose.override.yaml someone wrote by hand.
has_own_override() {
  [ -f "$1" ] && ! grep -qxF "$OVERRIDE_HEADER" "$1"
}

# Lets the container read your rules, your profile and Agent Desk's reviews.
#   - Docker creates a folder for a missing file, so only existing ones are listed.
share_personal_files() {
  local file="$INSTALL_DIR/compose.override.yaml" mounts
  if has_own_override "$file"; then
    say "Keeping your own compose.override.yaml. See README: Make it yours."
    return 0
  fi
  mounts="$(personal_mounts)"
  if [ -z "$mounts" ]; then
    rm -f "$file"
    return 0
  fi
  printf '%s\nservices:\n  review-coach:\n    volumes:\n%s\n' "$OVERRIDE_HEADER" "$mounts" > "$file"
}

# - Register editor links on Linux.
install_neovim_links() {
  command -v xdg-mime >/dev/null 2>&1 || return 0
  local bin="$HOME/.local/bin/review-coach-open" apps="$HOME/.local/share/applications"
  mkdir -p "$(dirname "$bin")" "$apps" "${XDG_CONFIG_HOME:-$HOME/.config}"
  install -m 755 "$INSTALL_DIR/host/review-coach-open" "$bin"
  sed "s|REVIEW_COACH_OPEN_PATH|$bin|" "$INSTALL_DIR/host/review-coach-open.desktop" > "$apps/review-coach-open.desktop"
  xdg-mime default review-coach-open.desktop x-scheme-handler/review-coach
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$apps" >/dev/null 2>&1 || true
  say "Choose Neovim, VS Code or Zed in Review Coach."
}

# An install from scripts/install-service.sh, running or set to start at login.
has_old_service() {
  systemctl --user is-active --quiet review-coach.service 2>/dev/null \
    || systemctl --user is-enabled --quiet review-coach.service 2>/dev/null
}

# Another copy on the same port makes the new one fail to start; name it instead.
check_port_free() {
  local port others
  port="$(env_value REVIEW_COACH_PORT)"
  others="$(docker ps --filter "publish=${port:-4477}" --format '{{.Names}}|{{.Label "com.docker.compose.project.working_dir"}}' \
    | grep -v "|$INSTALL_DIR\$" || true)"
  [ -z "$others" ] || fail "Port ${port:-4477} is taken by another copy: ${others%%|*} (from ${others#*|}). Stop it with: docker stop ${others%%|*}"
  # - An older install without Docker (scripts/install-service.sh) restarts at every login; retire it.
  if has_old_service; then
    say "Stopping the older Review Coach that runs without Docker (review-coach.service)"
    systemctl --user disable --now review-coach.service >/dev/null 2>&1 || true
    sleep 1
  fi
  if curl -fs "http://127.0.0.1:${port:-4477}/" >/dev/null 2>&1 && [ -z "$(cd "$INSTALL_DIR" && docker compose ps -q 2>/dev/null)" ]; then
    fail "Something outside Docker already answers on port ${port:-4477}, maybe an old 'npm start'. See what: ss -ltnp | grep ${port:-4477}"
  fi
}

start_app() {
  check_port_free
  say "Building and starting (the first time takes a few minutes)"
  (cd "$INSTALL_DIR" && docker compose up -d --build --quiet-pull)
}

wait_and_open() {
  local port url
  port="$(env_value REVIEW_COACH_PORT)"
  url="http://127.0.0.1:${port:-4477}"
  for _ in $(seq 1 90); do
    curl -fs "$url/api/inbox" >/dev/null 2>&1 && break
    sleep 2
  done
  curl -fs "$url/api/inbox" >/dev/null 2>&1 || fail "It did not start. See: cd $INSTALL_DIR && docker compose logs"
  say "Review Coach is running: $url"
  open_browser "$url"
}

open_browser() {
  if command -v xdg-open >/dev/null 2>&1; then xdg-open "$1" >/dev/null 2>&1 || true
  elif [ "$(uname)" = "Darwin" ]; then open "$1" || true
  fi
}

check_tools
log_in_to_github
get_code
write_settings
share_personal_files
install_neovim_links
start_app
wait_and_open
