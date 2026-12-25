-- Nvim.applescript
-- Ghostty wrapper: opens files in Neovim inside a new Ghostty window.
-- Relies on Ghostty's native AppleScript dictionary (macOS, Ghostty >= 1.3.0).
--
-- The surface configuration `command` field is a shell command string, so
-- each file path is shell-quoted with `quoted form of`.

property nvimPath : "/opt/homebrew/bin/nvim"

on run
	tell application "Ghostty"
		activate
		set cfg to new surface configuration
		set command of cfg to nvimPath
		set win to new window with configuration cfg
	end tell
end run

on open fileList
	set cmd to nvimPath
	repeat with f in fileList
		set cmd to cmd & " " & quoted form of (POSIX path of f)
	end repeat
	tell application "Ghostty"
		activate
		set cfg to new surface configuration
		set command of cfg to cmd
		set win to new window with configuration cfg
	end tell
end open
