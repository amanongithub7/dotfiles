# enable powerlevel10k instant prompt. 
# should stay close to the top of ~/.zshrc.
# initialization code that may require console input (password prompts, [y/n]
# confirmations, etc.) must go above this block; everything else may go below.
if [[ -r "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh" ]]; then
  source "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh"
fi

# path shims
export PATH="$HOME/.npm-packages/bin:$PATH"   # npm package binaries
export PATH="/usr/local/bin:$PATH"            # legacy user-specific binaries
export PATH="/opt/homebrew/bin:$PATH"         # homebrew-installed binaries

# disable homebrewe hints
export HOMEBREW_NO_ENV_HINTS=1

# API keys and other secrets
# the file is gitignored; ~/.config/secrets.zsh is a symlink to dotfiles/zsh/secrets.zsh
# NOTE: exports only -- powerlevel10k's instant prompt is already active above, so
# anything this file writes to stdout/stderr would corrupt the prompt
[[ -r ~/.config/secrets.zsh ]] && source ~/.config/secrets.zsh

# nvm setup (lazy-loaded: nvm.sh is sourced on first nvm/node/npm/npx call to keep startup fast)
export NVM_DIR="$HOME/.nvm"
_load_nvm() {
  unset -f _load_nvm nvm node npm npx
  [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
  [ -s "$NVM_DIR/bash_completion" ] && \. "$NVM_DIR/bash_completion"
}
nvm() { _load_nvm; nvm "$@"; }
node() { _load_nvm; nvm use --silent default >/dev/null; command node "$@"; }
npm()  { _load_nvm; nvm use --silent default >/dev/null; command npm "$@"; }
npx()  { _load_nvm; nvm use --silent default >/dev/null; command npx "$@"; }

# zinit - zsh plugin manager
#
# home directory for zinit and plugins
ZINIT_HOME="${XDG_DATA_HOME:-${HOME}/.local/share}/zinit/zinit.git"

# download zinit if it doesn't exist
if [ ! -d "$ZINIT_HOME" ]; then
	mkdir -p "$(dirname $ZINIT_HOME)"
	git clone https://github.com/zdharma-continuum/zinit.git "$ZINIT_HOME" 
fi

# load zinit
source "${ZINIT_HOME}/zinit.zsh"

# themes
# Tokyo Night across the whole stack (ghostty, tmux, neovim, bat, eza, fzf,
# yazi, zotero). All palette values live in dotfiles/themes/palette/*.toml and
# the derived files are produced by dotfiles/themes/gen.sh.
#
# theme.zsh is sourced further down, AFTER FZF_DEFAULT_OPTS has been defined,
# because it captures that as the colour-free base and appends the active
# flavor's --color block. Sourcing it earlier would capture an empty base.
#
# Switching:  theme night | storm | day | auto | status
# (zsh function, not a script -- see the header of theme.zsh for why it has to
# run in the calling shell.)

zinit light zsh-users/zsh-completions

# styling for recommender systems
# disable sort when completing `git checkout`
zstyle ':completion:*:git-checkout:*' sort false
# zstyle ':completion:*' matcher-list 'm:{a-z}={A-Za-z}'
# set descriptions format to enable group support
# NOTE: don't use escape sequences (like '%F{red}%d%f') here, fzf-tab will ignore them
zstyle ':completion:*:descriptions' format '[%d]'
zstyle ':completion:*' list-colors "${(s.:.)LS_COLORS}"
zstyle ':completion:*' menu no

# completions are initialized by oh-my-zsh's compinit (see oh-my-zsh setup below)

# fzf default options - use bat, show previews and have borders.
# The --color block is added by theme.zsh (sourced just below), which must come
# after this so it can capture the colour-free base.
export FZF_DEFAULT_OPTS="${FZF_DEFAULT_OPTS} \
  --height 40% \
  --layout=reverse \
  --border \
  --preview='less {}' \
  --preview-window=right:60%:wrap \
  --bind \"ctrl-a:select-all,ctrl-d:deselect-all\""

# Tokyo Night theme: sets EZA_CONFIG_DIR, BAT_THEME, BAT_THEME_{LIGHT,DARK} and
# appends the active flavor's fzf colors. Defines the `theme` command.
source ~/dotfiles/zsh/theme.zsh

export LESSOPEN='|~/.lessfilter.sh %s'

# zinit import for powerlevel10k
zinit ice depth=1; zinit light romkatv/powerlevel10k

# oh-my-zsh setup with plugins
# NOTE: everything oh-my-zsh reads during its own initialization (compinit, the
# update check) must be set BEFORE it is sourced -- oh-my-zsh.sh runs them itself.
export ZSH="$HOME/.oh-my-zsh"
export ZSH_COMPDUMP=$ZSH/cache/.zcompdump # dump zsh completions in the specified directory, not in $HOME
export ZSH_DISABLE_COMPFIX=true            # skip compaudit's security scan of every fpath dir
zstyle ':omz:update' mode disabled         # no git-fetch on startup; run `omz update` manually
plugins=(git zsh-autosuggestions zsh-syntax-highlighting web-search macos)
source $ZSH/oh-my-zsh.sh

# fzf-tab needs to be loaded after compinit (initialized by oh-my-zsh above)
# but before plugins which will wrap widgets such as auto-suggestions
zinit light Aloxaf/fzf-tab

# zsh history configuration
HISTSIZE=5000
HISTFILE=~/.zsh_history
SAVEHIST=$HISTSIZE
HISTDUP=erase
setopt appendhistory
setopt sharehistory
setopt hist_ignore_space
setopt hist_ignore_all_dups
setopt hist_save_no_dups
setopt hist_ignore_dups
setopt hist_find_no_dups 

# vi mode
#
# Nothing else in this file, oh-my-zsh or zinit enables it, so without this line
# the main keymap stays emacs and the comment below is a lie. Concretely, with
# emacs mode `Esc h` runs run-help on the preceding command instead of leaving
# the line in command mode, which is why Esc then h inserts or misfires rather
# than moving the cursor.
#
# Keep this line above the keybinds at the end of this file: `bindkey -v` swaps
# the MAIN keymap to vi insert, and those bindings are written afterwards. It is
# only vi insert and vi command that change -- the `.safe` keymap keeps the
# emacs bindings, so `Esc h` and `Esc ?` stay swallowed there.
bindkey -v
# 10 ms, not zsh's 400 ms default, so Esc registers as a mode change immediately
# rather than after a visible pause. A longer value also lets a quick Esc-then-key
# pair arrive as one `Esc <key>` sequence, which runs an emacs binding rather than
# two vi keys.
KEYTIMEOUT=1

# Edit the command line in $EDITOR (nvim, set at the bottom of this file) when a
# one-liner grows into a loop or a multi-line pipeline: the buffer is handed to
# the editor and the saved text replaces the command line.
#
# zsh ships this as an autoload function but only binds it in the emacs keymap,
# which this file no longer uses, so it has to be bound in both vi maps here.
autoload -Uz edit-command-line
# ^X^E in insert mode, matching the emacs binding zsh ships, so the muscle memory
# survives the switch to vi mode.
bindkey -M viins '^X^E' edit-command-line
# `v` in command mode, the shorter route once Esc is already habit.
bindkey -M vicmd 'v' edit-command-line

# tmux-sessionizer keybind
bindkey -s ^o "tmux-sessionizer\n"

# oh-my-zsh update policy is set above, before oh-my-zsh.sh is sourced

# auto-completion key bindings for previous and next
bindkey '^p' history-search-backward
bindkey '^n' history-search-forward

zstyle ':fzf-tab:*' use-fzf-default-opts yes
# use lessfilter for previews
zstyle ':fzf-tab:complete:*:*' fzf-preview 'less ${(Q)realpath}'

# fuzzy finder, zoxide and direnv initialization
eval "$(fzf --zsh)"
eval "$(zoxide init zsh)"
eval "$(direnv hook zsh)"

# load powerlevel10k
# to customize prompt, run `p10k configure` or edit ~/.p10k.zsh.
[[ ! -f ~/.p10k.zsh ]] || source ~/.p10k.zsh

# Remap the prompt's fixed 256-colour indices onto theme-relative base colours,
# so the prompt follows `theme` like everything else. Must come AFTER
# ~/.p10k.zsh, which is what sets the originals it overrides.
[[ -r ~/dotfiles/zsh/p10k-theme.zsh ]] && source ~/dotfiles/zsh/p10k-theme.zsh

# aliases
if [[ -o interactive ]]; then
  [[ -r ~/dotfiles/zsh/personal_aliases.zsh ]] && source ~/dotfiles/zsh/personal_aliases.zsh
fi

# golang
#
# go root directory
export GOROOT="/usr/local/go"

# >>> conda initialize (lazy) >>>
# conda.sh is sourced on first `conda` call to keep startup fast
conda() {
  unset -f conda
  if [ -f "/opt/miniconda3/etc/profile.d/conda.sh" ]; then
    . "/opt/miniconda3/etc/profile.d/conda.sh"
  else
    export PATH="/opt/miniconda3/bin:$PATH"
  fi
  # re-wrap the real conda function for tmux env inheritance once initialized
  [[ -n "$TMUX" ]] && source ~/.config/tmux/plugins/tmux-conda-inherit/conda-inherit.sh
  conda "$@"
}
# <<< conda initialize (lazy) <<<

# tmux-conda-inherit tmux plugin setup
if [[ -n "$TMUX" ]]; then
  export flavor='conda'  # Change to 'conda' or 'mamba' if needed
fi

# set neovim as default editor
export EDITOR=nvim
export VISUAL=nvim

unset LS_COLORS # in order to force eza to refer to EZA_CONFIG_DIR for theme

# python utils - pipx, virtualenv and pyenv
# for applications installed by pipx
export PATH="$PATH:/Users/aman/.local/bin"

# source virtualenv wrapper functions
source ~/.zsh_functions/venv_wrapper.sh

# load private key into the ssh agent
ssh-add --apple-use-keychain ~/.ssh/id_ed25519 &> /dev/null

# required by pyenv
# NOTE: deliberately NOT `eval "$(pyenv init -)"` -- that runs `pyenv rehash` on
# every shell start (~0.24s) and forks a `bash` subshell to rewrite PATH. Putting
# the shims on PATH directly resolves versions identically without paying that.
# Tradeoff: loses pyenv's argument tab-completion and `pyenv shell` switching;
# `pyenv local` / `pyenv global` and all shims still work.
export PYENV_ROOT="$HOME/.pyenv"
export PATH="$PYENV_ROOT/bin:$PYENV_ROOT/shims:$PATH"

# always enter a tmux session when a z shell is initialized
#
# The `-o interactive && -t 0` test is not decoration. `tmux new-session`
# asks for a CLIENT, and a client cannot be drawn without a terminal; the
# condition used to test only $TMUX, so any headless spawn of zsh (the DSH
# harness, a git hook, a script running `zsh -i -c ...`) satisfied it and tmux
# died with "open terminal failed: not a terminal" -- printed AFTER
# powerlevel10k's instant prompt, which turned the noise into p10k's
# "console output during zsh initialization" warning on every shell start.
# `-o interactive` keeps a hand-run `zsh -i -c 'git status'` from attaching and
# swallowing its own command; `-t 0` keeps terminal-less spawns quiet. Both are
# true in Ghostty and over SSH, so normal shells still auto-attach.
#
# The socket dance below is what makes the guard survive its own restart. When a
# tmux server dies without unlinking its socket, and on macOS it often does --
# `tmux kill-server` followed by quitting the terminal leaves
# /private/tmp/tmux-501/default behind -- the next `tmux new-session` finds a
# socket file where a server should be. The client spends its one connection
# attempt on that dead socket, the attempt fails, and tmux exits WITHOUT ever
# starting a server, so no session appears and no error is printed either. That
# is the failure this branch exists for: the guard fires, the prompt comes back,
# and `home` simply never gets created. A live-but-hung server is the same shape
# from the client's side, so every non-zero answer from the probe is treated as
# a stale socket, removed, and then the session is started again. `timeout`
# bounds the probe; without it a server that accepts the connection and then
# says nothing would hang shell startup instead of failing.
if [[ -o interactive && -t 0 && -z "$TMUX" ]] && (( $+commands[tmux] )); then
  _dsh_sock="${TMPDIR:-/tmp}/tmux-$(id -u)/default"
  if (( $+commands[timeout] )); then
    timeout 2 tmux -S "$_dsh_sock" list-sessions >/dev/null 2>&1 && _dsh_server=0 || _dsh_server=$?
  else
    tmux -S "$_dsh_sock" list-sessions >/dev/null 2>&1 && _dsh_server=0 || _dsh_server=$?
  fi
  # 0 means a server answered: leave its socket alone. 1 is tmux refusing the
  # connect, i.e. the file is a leftover. 124/125 are timeout's own exits and
  # 143 is timeout's SIGTERM, and all three mean a server took the connection
  # and then went quiet. Every non-zero case gets the stale file removed.
  if (( _dsh_server != 0 )); then
    rm -f "$_dsh_sock"
  fi
  unset _dsh_sock _dsh_server

  # The `home` layout (Neovim on ~/org in window 1, a shell in window 2) is built
  # by the after-new-session hook in tmux/tmux.conf, so `-A` is enough here: the
  # hook fires once, when the session is created, and never on a plain attach.
  tmux new-session -A -s home
fi
