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

It is sourced from `.zshrc` *after* `FZF_DEFAULT_OPTS` is defined, because it
captures that as the colour-free base and appends the active flavour's `--color`
block. Sourcing it earlier would capture an empty base.

It is a shell function rather than a script so that switching a flavour updates
the environment of the shell you are already in — see
[themes/README.md](../themes/README.md).

