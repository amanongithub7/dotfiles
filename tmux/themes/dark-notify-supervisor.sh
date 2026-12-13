#!/usr/bin/env bash
# Keeps tmux-dark-notify's runner alive for exactly as long as the tmux server
# that started it, and reaps every runner that has lost its server.
#
# The plugin (erikw/tmux-dark-notify, MIT) has three lifecycle holes, all of
# them still present upstream (main == 49d12c5, 2026-02-08):
#
#   1. main.tmux:10 backgrounds the runner with `$RUNNER &` and exits, so the
#      runner is reparented to launchd immediately and belongs to no process
#      tree. tmux signals only the commands it spawned itself as run-shell jobs,
#      so when that server dies the runner is never told: it keeps its
#      dark-notify(1) watcher, and keeps respawning one every second once its
#      socket no longer has a server, for the rest of the boot.
#   2. runner:35 installs `trap cleanup EXIT` before the duplicate check, and the
#      "already running" branch at runner:42 is a plain `exit 0`. That fires
#      cleanup, which removes the PID file the *surviving* runner owns, so the
#      next load finds no PID file and starts yet another runner: one more
#      orphan per config reload or session restore.
#   3. runner:28-33 cleanup() only tidies up and never exits, so even a
#      delivered TERM/HUP/INT lets the loop resume. The runner survives anything
#      short of SIGKILL, and restarts dark-notify(1) a second later.
#
# There is a fourth trap, which bites anything that tries to adopt the runner:
# the duplicate check at runner:38-42 accepts a PID file holding *any* live PID,
# its own included, and runner:48 writes that file itself. So the helper must
# never write the runner's PID file for it -- the runner would read its own PID,
# conclude a rival is running and exit 0. This script only writes the file after
# the runner has come up, and only when the file is missing or names a dead
# process.
#
# A reload leaves the previous supervisor for this socket alive, so the new one
# retires it by its command line; the PID file cannot do that job, because the
# plugin's duplicate-runner exit deletes it (hole 2).
#
# This script is started as a tmux `run -b` job, which tmux does own and does
# signal when the server exits. It sweeps orphaned runners, adopts the plugin's
# runner as its own child, and takes that child and its dark-notify(1) watcher
# down with the server. Since a runner with no supervising parent is by
# definition a leak, the sweep is safe to repeat, and no leak outlives a poll.
#
# Invoked from tmux.conf:
#   run -b '~/.config/tmux/themes/dark-notify-supervisor.sh "#{socket_path}" "#{pid}"'
# $1 is the tmux socket path, $2 the server's PID.

set -uo pipefail

SOCK="${1:?socket path required}"
SERVER_PID="${2:?server pid required}"

PLUGIN_BASE="${TMUX_PLUGIN_MANAGER_PATH:-$HOME/.config/tmux/plugins}"
PLUGIN_DIR="${PLUGIN_BASE%/}/tmux-dark-notify"
RUNNER="$PLUGIN_DIR/scripts/tmux-dark-notify-runner.sh"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/tmux"
SOCKET_DIR="$(dirname "$SOCK")"
PID_FILE="$STATE_DIR/tmux-dark-notify-$(md5 -qs "$SOCK").pid"
POLL_SECONDS=5

SELF_PID=$$
RUNNER_PID=
WATCHDOG_PID=

# SIGKILL a runner and whatever it spawned. Its own trap cannot be relied on to
# stop it (hole 3), so its children are snapshotted first -- once the parent is
# gone they are reparented and pgrep -P can no longer find them -- then killed by
# PID. This is what keeps a `dark-notify` watcher from being orphaned in turn.
kill_runner() {
	local pid="$1" children=""
	children="$(pgrep -P "$pid" 2>/dev/null || true)"
	kill -9 "$pid" 2>/dev/null || true
	[[ -n "$children" ]] && kill -9 $children 2>/dev/null || true
}

# Every runner that no live supervisor owns is a leak. That is the runner the
# plugin just made during this load (parented to launchd, or still a child of
# tpm's job shell for the moment), a runner whose server has died, or a leftover
# from before this script existed. A runner whose parent is a live supervisor is
# left alone -- that is another server's watcher, or this server's predecessor
# while a config reload is still settling.
sweep_orphans() {
	local pid ppid parent
	for pid in $(pgrep -f "tmux-dark-notify-runner\.sh" 2>/dev/null || true); do
		[[ "$pid" == "$RUNNER_PID" ]] && continue
		ppid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"
		if [[ -n "$ppid" && "$ppid" != "1" ]]; then
			parent="$(ps -o command= -p "$ppid" 2>/dev/null || true)"
			[[ "$parent" == *dark-notify-supervisor.sh* ]] && continue
		fi
		kill_runner "$pid"
	done
	# A dark-notify(1) whose runner is gone has nothing left to drive it.
	for pid in $(pgrep -f "dark-notify -c " 2>/dev/null || true); do
		ppid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"
		[[ "$ppid" == "1" ]] || continue
		kill -9 "$pid" 2>/dev/null || true
	done
}

# PID files are keyed by md5 of the socket path, so a key can be turned back into
# a socket by hashing the socket files still lying around (tmux leaves them
# behind after kill-server). A file whose socket no longer answers belongs to a
# dead server: reap its runner, drop the file, drop the socket. Our own socket is
# skipped, because it is live by definition and handled below.
cleanup_stale_state() {
	local file key sock pid candidate age
	for file in "$STATE_DIR"/tmux-dark-notify-*.pid; do
		[[ -f "$file" ]] || continue
		key="$(basename "$file")"
		key="${key#tmux-dark-notify-}"
		key="${key%.pid}"
		sock=""
		for candidate in "$SOCKET_DIR"/*; do
			[[ -e "$candidate" ]] || continue
			if [[ "$(md5 -qs "$candidate")" == "$key" ]]; then
				sock="$candidate"
				break
			fi
		done
		[[ "$sock" == "$SOCK" ]] && continue
		if [[ -n "$sock" ]] && tmux -S "$sock" display-message -p '#{pid}' >/dev/null 2>&1; then
			continue # a live server still owns this file
		fi
		pid="$(cat "$file" 2>/dev/null || true)"
		[[ -n "$pid" ]] && kill_runner "$pid"
		rm -f "$file"
		[[ -n "$sock" ]] && rm -f "$sock"
	done

	# Socket files outlive their server too, and a dead one with no PID file left
	# to name it would otherwise linger forever. A file that answers no server and
	# has not been touched for a minute is dead; the age guard keeps this away
	# from a server that is only halfway through starting up.
	for candidate in "$SOCKET_DIR"/*; do
		[[ -e "$candidate" ]] || continue
		[[ "$candidate" == "$SOCK" ]] && continue
		age=$(( $(date +%s) - $(stat -f %m "$candidate" 2>/dev/null || date +%s) ))
		[[ "$age" -lt 60 ]] && continue
		tmux -S "$candidate" display-message -p '#{pid}' >/dev/null 2>&1 && continue
		rm -f "$candidate"
	done
}

# When the config is reloaded, or the same socket gets a new server, a previous
# supervisor for this socket may still be running its own runner. Retiring it is
# what stops a reload from leaving two watchers behind. The PID file cannot do
# this job, because the plugin's duplicate-runner exit deletes it (hole 2), so
# the predecessors are found by their command line, which carries this socket.
# Their TERM trap does exit, so they clean up their own runner and watchdog.
retire_predecessors() {
	local pid cmd deadline running
	for pid in $(pgrep -f "dark-notify-supervisor\.sh" 2>/dev/null || true); do
		[[ "$pid" == "$SELF_PID" ]] && continue
		cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
		[[ "$cmd" == *"$SOCK "* ]] || continue
		kill -TERM "$pid" 2>/dev/null || true
	done
	deadline=$(( $(date +%s) + 3 ))
	while :; do
		running=""
		for pid in $(pgrep -f "dark-notify-supervisor\.sh" 2>/dev/null || true); do
			[[ "$pid" == "$SELF_PID" ]] && continue
			cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
			[[ "$cmd" == *"$SOCK "* ]] && running="yes"
		done
		[[ -z "$running" ]] && break
		[[ "$(date +%s)" -ge "$deadline" ]] && break
		sleep 0.1
	done
}

cleanup() {
	[[ -n "$RUNNER_PID" ]] && kill_runner "$RUNNER_PID"
	[[ -n "$WATCHDOG_PID" ]] && kill -9 "$WATCHDOG_PID" 2>/dev/null || true
	# Only drop the PID file while it still names our runner: after a reload the
	# successor may already have claimed it, and its runner must stay tracked.
	if [[ -n "$RUNNER_PID" && "$(cat "$PID_FILE" 2>/dev/null || true)" == "$RUNNER_PID" ]]; then
		rm -f "$PID_FILE"
	fi
}

# Watch our server. While it lives: reap anything that lost its server, and put
# the plugin's PID file back if the plugin's own duplicate-runner exit removed it
# (hole 2) -- but never while it names a live process, or a config reload's
# successor would be fought over. When it dies: end this job, which takes the
# runner down with it. tmux TERMs us on a normal exit; the poll covers a server
# that never got the chance to (kill -9, a panic).
watchdog() {
	local current
	while :; do
		sleep "$POLL_SECONDS"
		sweep_orphans
		cleanup_stale_state
		if [[ -n "$RUNNER_PID" ]] && kill -0 "$RUNNER_PID" 2>/dev/null; then
			current="$(cat "$PID_FILE" 2>/dev/null || true)"
			if [[ "$current" != "$RUNNER_PID" ]]; then
				if [[ -z "$current" ]] || ! kill -0 "$current" 2>/dev/null; then
					printf '%s\n' "$RUNNER_PID" >"$PID_FILE"
				fi
			fi
		fi
		if ! kill -0 "$SERVER_PID" 2>/dev/null; then
			current="$(tmux -S "$SOCK" display-message -p '#{pid}' 2>/dev/null || true)"
			[[ "$current" == "$SERVER_PID" ]] || {
				kill -TERM "$SELF_PID" 2>/dev/null
				return
			}
		fi
	done
}

mkdir -p "$STATE_DIR"

trap cleanup EXIT
trap 'exit 0' TERM HUP INT

if [[ ! -x "$RUNNER" ]]; then
	echo "tmux-dark-notify runner not found: $RUNNER" >&2
	exit 1
fi

# Let the runner the plugin started for this load appear, then take it out, so
# the two of us cannot race for the PID file. tpm's job forks it before this line
# runs, and the second pass catches one that was still starting when the first
# looked.
sweep_orphans
sleep 0.3
sweep_orphans
retire_predecessors
sweep_orphans
cleanup_stale_state

# Exactly one runner for this socket, and from here on it is our child. It writes
# the PID file itself (runner:48); writing it here instead would make the runner
# see its own PID and exit.
rm -f "$PID_FILE"
"$RUNNER" >/dev/null 2>&1 &
RUNNER_PID=$!
for _ in $(seq 20); do
	kill -0 "$RUNNER_PID" 2>/dev/null || break
	[[ -f "$PID_FILE" ]] && break
	sleep 0.1
done
if ! kill -0 "$RUNNER_PID" 2>/dev/null; then
	wait "$RUNNER_PID" 2>/dev/null || true
	echo "tmux-dark-notify: runner exited during startup; check brew(1) and dark-notify(1) in PATH" >&2
	exit 1
fi

watchdog &
WATCHDOG_PID=$!

wait "$RUNNER_PID"
