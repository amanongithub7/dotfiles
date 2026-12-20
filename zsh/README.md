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

