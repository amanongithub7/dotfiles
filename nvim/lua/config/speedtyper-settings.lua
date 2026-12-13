-- Snacks picker front end for speedtyper's settings.
--
-- speedtyper v2 ships no picker for its settings: the whole settings UI is the
-- `:SpeedtyperSettings <option> [value]` command family, built in
-- nvim/lazy.nvim/speedtyper.nvim/lua/speedtyper/settings.lua:231, and that
-- command only exists after `:Speedtyper` has run once. This module lists the
-- same subcommands in a picker, shows the current value beside each of them, and
-- applies every change by calling the plugin's own command, so argument checking,
-- saving and redraw stay the plugin's job. The one exception is the round
-- settings (game mode, round length, punctuation/numbers), which have no
-- subcommand and are therefore written directly.

local M = {}

---@type { group: string, label: string }[]
local round_groups = {
  { group = "game_mode", label = "game mode" },
  { group = "length", label = "round length" },
  { group = "text_variant", label = "text" },
}

---The plugin's settings singleton, with disk state loaded and its commands
---registered.
---@return table
local function settings()
  local s = require("speedtyper.settings")
  -- merge the JSON in stdpath("data") over the in-memory defaults; without this
  -- a save would write defaults over a customised file
  s:load()
  if vim.fn.exists(":SpeedtyperSettings") == 0 then
    s:create_user_commands()
  end
  return s
end

---@param option string
---@return any
local function value_of(option)
  return settings().general[option]
end

---Two columns: the option name and its current value, dimmed.
---@param item table
---@return snacks.picker.Highlight[]
local function format(item)
  return {
    { item.text, "SnacksPickerFile" },
    { "  " },
    { item.comment or "", "SnacksPickerComment" },
  }
end

---Human-readable current value of one option.
---@param option string
---@return string
function M.describe(option)
  if option == "reset_settings" then
    return "restore defaults"
  elseif option == "info" then
    return "what an option does"
  elseif option == "keymaps" then
    return "edit keys"
  end
  local current = value_of(option)
  if type(current) == "boolean" then
    return current and "on" or "off"
  elseif type(current) == "number" then
    return tostring(current)
  end
  return tostring(settings():get_selected(option))
end

---Run one `:SpeedtyperSettings` invocation. Arguments go through nvim_cmd
---rather than a command string, so values containing spaces (`keymaps
---press_button <CR> <2-LeftMouse>`) survive.
---@param option string
---@param argument? string
function M.apply(option, argument)
  local args = { option }
  if argument then
    vim.list_extend(args, vim.split(argument, " ", { trimempty = true }))
  end
  local ok, err = pcall(vim.api.nvim_cmd, { cmd = "SpeedtyperSettings", args = args }, {})
  if not ok then
    vim.notify("speedtyper: " .. tostring(err), vim.log.levels.ERROR)
  end
end

---Keys are the only setting whose value is free text after a choice.
---@param keymap string
local function input_keys(keymap)
  vim.ui.input({
    prompt = ("SpeedtyperSettings keymaps %s (keys, space separated): "):format(keymap),
  }, function(entered)
    if entered and entered ~= "" then
      M.apply("keymaps", keymap .. " " .. entered)
    end
  end)
end

---Second level: the values the plugin's own completion offers for an option.
---@param option string
function M.pick_value(option)
  local choices = vim.fn.getcompletion("SpeedtyperSettings " .. option .. " ", "cmdline")
  if #choices == 0 then
    -- numbers (sound_volume, rain_lives, ...) have no completion
    vim.ui.input({ prompt = ("SpeedtyperSettings %s: "):format(option) }, function(entered)
      if entered and entered ~= "" then
        M.apply(option, entered)
      end
    end)
    return
  end
  -- mark the value that is active right now
  local current = option == "keymaps" and "" or M.describe(option)
  local Snacks = require("snacks")
  Snacks.picker.pick({
    title = "speedtyper · " .. option,
    format = format,
    items = vim.tbl_map(function(choice)
      return {
        text = choice,
        value = choice,
        comment = choice == current and "current" or nil,
      }
    end, choices),
    confirm = function(picker, item)
      picker:close()
      if not item then
        return
      end
      if option == "keymaps" then
        input_keys(item.value)
      else
        M.apply(option, item.value)
      end
    end,
  })
end

---@param group string
---@return string
local function round_active(group)
  for key, selected in pairs(settings().round[group]) do
    if selected then
      return key
    end
  end
  return ""
end

---Set the one active key of a round group, exactly as the in-game menu does.
---@param group string
---@param choice string
function M.set_round(group, choice)
  local s = settings()
  if not s.round[group] or s.round[group][choice] == nil then
    return
  end
  for key in pairs(s.round[group]) do
    s.round[group][key] = false
  end
  s.round[group][choice] = true
  s:save()
  pcall(function()
    require("speedtyper.ui"):redraw()
  end)
end

---@param group string
local function pick_round(group)
  local label = "round settings"
  for _, entry in ipairs(round_groups) do
    if entry.group == group then
      label = entry.label
    end
  end
  local keys = vim.tbl_keys(settings().round[group])
  table.sort(keys)
  local Snacks = require("snacks")
  Snacks.picker.pick({
    title = "speedtyper · " .. label,
    format = format,
    items = vim.tbl_map(function(key)
      return { text = key, value = key, comment = key == round_active(group) and "current" or nil }
    end, keys),
    confirm = function(picker, item)
      picker:close()
      if item then
        M.set_round(group, item.value)
      end
    end,
  })
end

---One row per `:SpeedtyperSettings` subcommand, plus the round settings.
---@return table[]
function M.items()
  local items = {}
  for _, option in ipairs(vim.fn.getcompletion("SpeedtyperSettings ", "cmdline")) do
    items[#items + 1] = { text = option, value = option, comment = M.describe(option) }
  end
  for _, entry in ipairs(round_groups) do
    items[#items + 1] = {
      text = entry.group,
      value = "round:" .. entry.group,
      comment = ("%s · %s"):format(entry.label, round_active(entry.group)),
    }
  end
  return items
end

---What a chosen row does.
---@param option string
function M.select(option)
  local group = option:match("^round:(.*)$")
  if group then
    pick_round(group)
  elseif option == "reset_settings" then
    -- the plugin asks its own "No / Yes" confirmation; set
    -- `ui_select = true` in the snacks options to get a picker there too
    M.apply("reset_settings")
  else
    M.pick_value(option)
  end
end

function M.open()
  local Snacks = require("snacks")
  Snacks.picker.pick({
    title = "speedtyper settings",
    format = format,
    items = M.items(),
    confirm = function(picker, item)
      picker:close()
      if item then
        M.select(item.value)
      end
    end,
  })
end

return M
