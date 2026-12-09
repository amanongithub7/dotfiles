#!/usr/bin/env bash
#
# Pull every already-open window back to the workspace its application is
# assigned to in aerospace.toml.
#
# Why this exists: `on-window-detected` callbacks fire only for windows that are
# newly detected, so a rule you just wrote does nothing for the windows you
# already have open. Newer AeroSpace releases expose
# `run-callback on-window-detected --for-every-window` for exactly this, but the
# installed release (0.20.1-Beta) has neither that command nor the string form
# of `if`, so this script replays the same rules instead.
#
# The rule list in the config file is the single source of truth: this script
# reads it rather than keeping a second copy of the mapping.
#
# Windows whose application has no rule are left exactly where they are.

set -euo pipefail

AEROSPACE=${AEROSPACE:-/opt/homebrew/bin/aerospace}
CONFIG=${AEROSPACE_CONFIG:-$HOME/.config/aerospace/aerospace.toml}

if [[ ! -x $AEROSPACE ]]; then
  echo "rehome: no aerospace binary at $AEROSPACE" >&2
  exit 1
fi

if [[ ! -r $CONFIG ]]; then
  echo "rehome: cannot read config at $CONFIG" >&2
  exit 1
fi

# Print "app-bundle-id workspace" for every on-window-detected rule whose action
# is a move to a workspace.
mapping() {
  python3 - "$CONFIG" <<'PY'
import sys, tomllib

with open(sys.argv[1], "rb") as fh:
    config = tomllib.load(fh)

for rule in config.get("on-window-detected", []):
    condition = rule.get("if", {})
    action = rule.get("run", "")
    if not isinstance(condition, dict):
        continue
    app = condition.get("app-id")
    if app and action.startswith("move-node-to-workspace "):
        print(app, action.split()[-1])
PY
}

moved=0
failed=0

while read -r app workspace; do
  if [[ -z ${app:-} ]]; then
    continue
  fi
  while read -r window_id bundle; do
    if [[ $bundle != "$app" ]]; then
      continue
    fi
    # The common case is a window that is already home, which AeroSpace reports
    # with a "already belongs to workspace" tip on stderr and a zero exit code,
    # so both streams are dropped and failures are reported from the exit code.
    if "$AEROSPACE" move-node-to-workspace --window-id "$window_id" "$workspace" >/dev/null 2>&1; then
      moved=$((moved + 1))
    else
      echo "rehome: could not move window $window_id ($bundle) to $workspace" >&2
      failed=$((failed + 1))
    fi
  done < <("$AEROSPACE" list-windows --all --format '%{window-id} %{app-bundle-id}')
done < <(mapping)

printf 'rehome: %d window(s) on their home workspace' "$moved"
if (( failed > 0 )); then
  printf ', %d failed' "$failed"
fi
printf '\n'
