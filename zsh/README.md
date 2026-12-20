# 📟 My Z Shell Configuration

The `.zshrc` file contains my Z shell configuration for path shims,
powerlevel10k, zinit, conda, pyenv, gvm, etc.

A symlink `~/.zshrc` -> `~/dotfiles/zsh/.zshrc` keeps my dotfiles repo
and local zsh config in sync.

API keys live in `secrets.zsh`, which is **gitignored**. Like `.zshrc`, it is
symlinked into place and sourced from there:

```sh
ln -sfn ~/dotfiles/zsh/secrets.zsh ~/.config/secrets.zsh
```

## Theming

`theme.zsh` defines the `theme` command and the per-flavour environment that
**bat**, **eza** and **fzf** read:

```sh
theme night | storm | day   # pin a flavour
theme auto                  # follow the macOS appearance
theme status                # show pin, system appearance, and what is applied
```

It is sourced from `.zshrc` *after* `FZF_DEFAULT_OPTS` is defined, and it
contributes only the active flavour's `--color=` tokens to that variable. The
flavour's fzf file also carries folke's layout flags, which are deliberately
discarded: sourcing them appended a second copy of every flag on top of the
settings in `.zshrc`, and because later options win the theme's `--border=none`
was silently overriding the user's `--border`.

`.zshrc` assigns `FZF_DEFAULT_OPTS` outright rather than prefixing it with its
own inherited value. The variable is exported, so appending to it stacked
another copy of the base options in every nested shell, and any theme flags
inherited from a parent shell survived in the "colour-free" base.

A pane gets its environment from the shell running inside it, but a popup is
launched by the tmux **server** and inherits the server's environment instead.
The server captures these variables once when it starts and never refreshes them,
because `FZF_DEFAULT_OPTS` is not in tmux's default `update-environment` list.
`_tn_sync_tmux_env` therefore pushes `FZF_DEFAULT_OPTS`, `BAT_THEME`,
`BAT_THEME_LIGHT`, `BAT_THEME_DARK` and `EZA_CONFIG_DIR` into the server's global
environment on every shell start and every flavour change, and `tmux/tmux.conf`
adds the same five names to `update-environment`. Before that, `C-o` — a
`display-popup -E "tmux-sessionizer"` — ran fzf with a palette captured before
the last switch, so its finder was grey while the same `fzf` in a pane was
correct.

It is a shell function rather than a script so that switching a flavour updates
the environment of the shell you are already in — see
[themes/README.md](../themes/README.md).

Being a function also means it can only reach **one** shell. Every other open
shell keeps the `FZF_DEFAULT_OPTS`, `BAT_THEME` and `EZA_CONFIG_DIR` it exported
when it started, so an fzf picker in an older shell painted the previous flavour
while the terminal around it had already moved on. `_tn_precmd` therefore
compares `_tn_state_stamp` — a fingerprint of the pin and the two slot files —
against the stamp that shell last applied, and re-runs `_tn_apply` when they
differ. `resolved` is deliberately not part of the fingerprint, because it is an
output of `_tn_apply` rather than an input: a shell has to recompute the flavour
from the slots to follow a switch, and copying the last written value would
track the file instead of the theme. The check is three small file reads,
throttled to once every five seconds, and it now runs whether the mode is pinned
or `auto`; only the appearance half stays behind an `auto` test, because that is
the half that forks `defaults`.

## Applying a flavour and pushing it to the tools are separate steps

`_tn_apply` only exports the environment for the shell it runs in and records the
resolved flavour, so it writes no tool files. Everything that writes a file or
restarts a process — gitui, lazygit, yazi, Zotero, the TUI, the prompt and the
borders — lives in `_tn_propagate`, and that has to run once per flavour change
rather than once per shell, because restarting the borders on every shell start
would be absurd.

That split left a hole. The appearance can flip while a full-screen program holds
the terminal, and `precmd` never runs, so no shell observes the change; the next
shell to start then calls `_tn_apply`, which updates `resolved`, and the tools stay
on the previous flavour indefinitely. That is how `lazygit/config.yml` and
`gitui/theme.ron` came to sit on `tokyonight-storm` all morning on 2026-12-20 while
the laptop was in light mode and `resolved` already said `catppuccin-latte`.

The repair is the `propagated` state file. `_tn_propagate` records the flavour it
pushed, and `_tn_sync_needed` compares that against the flavour this shell resolved.
The bootstrap, and the `_tn_precmd` branch that follows another shell's switch, both
run `_tn_propagate` only when the comparison says the tools are behind. A flip
nobody saw is therefore repaired by the next shell that starts, while the second,
third and fourth shells to run find a fresh marker and do nothing.

Two caveats are worth knowing. `lazygit` and `gitui` read their configuration only
at start-up, so repairing the file does not repaint an instance that is already
open and those two need a restart to show the new flavour. And `theme status`
reports the slot state rather than what the tools have actually been pushed, so
`~/.local/state/theme/propagated` is the file to read when the two disagree.

