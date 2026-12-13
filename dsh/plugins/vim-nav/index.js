/**
 * vim-nav — host half.
 *
 * All of the work happens in the browser: the client half owns a modal key
 * state and listens on `window` in the capture phase, which is the seam this
 * plugin's probe build proved works. The host half exists only so the Loader
 * row is valid; it touches nothing else, because registering a fake desktop
 * command would add a row to the app's shortcut settings that can never fire.
 *
 * This file deliberately imports nothing. A profile-installed bundle is reached
 * through a symlink, so Node resolves its imports against the realpath
 * (~/dotfiles/...) rather than the profile directory, and a bare `schemastery`
 * import fails with ERR_MODULE_NOT_FOUND even though the profile has the
 * package. Adding a dependency would mean installing it beside the checkout,
 * which is not worth it for a plugin whose settings are three keys.
 *
 * Authored source: ~/dotfiles/dsh/plugins/vim-nav.
 * Install: plugin_manager { action: install_bundle, target: <that directory> }.
 */

export const name = 'vim-nav'

/**
 * Defaults, kept here as the single place to edit them (the client half has no
 * host Config service to read):
 *
 *   entry chord     'ctrl+space'   — arms the layer; Esc leaves it
 *   hint mode       on             — f labels every visible click target
 *   row cursor      on             — j / k step through rows
 *   transcript      on             — G to the newest turn, gg to the top
 *   HUD             on             — a one-line indicator under the composer
 *   hint scope      'root'         — 'sidebar' or 'conversation' to narrow it
 */
export const VIM_NAV_DEFAULTS = Object.freeze({
  keys: 'ctrl+space',
  hints: true,
  rows: true,
  scroll: true,
  hud: true,
  hintScope: 'root',
})

export function apply(ctx) {
  ctx.logger?.info?.('vim-nav: host half loaded (the browser half owns the keyboard)')
}
