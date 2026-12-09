-- pdf-dark.yazi -- dark-mode PDF page previews.
--
-- yazi's built-in `pdf` previewer shells out to `pdftoppm`, which always renders
-- a white page (that is what paper looks like), and yazi has no [preview] option
-- to change that. In dark mode that is a flashbang. This previewer performs the
-- same render and then "smart inverts" the page with ImageMagick:
--
--   -negate                 white paper -> black, black ink -> white
--   -modulate 100,100,200   rotate hue by 180 degrees, so coloured figures keep
--                           roughly their original hue instead of becoming their
--                           complements -- the same trick CSS dark-mode rules use
--                           with `filter: invert(1) hue-rotate(180deg)`
--
-- In light mode it behaves exactly like the built-in previewer.
--
-- Version note: peek/seek/preload below are the ones shipped in yazi 26.9.1
-- (yazi-plugin/preset/plugins/pdf.lua), which is what is installed here. The
-- nightly `main` sources have since renamed parts of this API -- `cx.active`
-- became `cx.tab` -- so do not copy those docs without re-checking the names
-- your yazi actually has. The checks in this file are: `fs.cha(url)` to test
-- existence, `cx.active.current.hovered` / `cx.active.preview.skip` for the
-- cursor, and `rt.term.light()` for the colour scheme.
--
-- "Dark" is yazi's own answer, not a separate guess: `rt.term.light()` is the
-- terminal's reported colour scheme, else the luma of its background
-- (yazi-emulator/src/emulator.rs `pub fn light(&self) -> Option<bool>`), which is
-- the same value that picks the light/dark flavour -- so the preview can never
-- disagree with the rest of the UI. It is nil until the terminal has answered and
-- on terminals that report neither, in which case we fall back to the macOS
-- appearance setting.
--
-- Cache note: `ya.file_cache(job)` hashes only the file and the page number
-- (yazi-plugin/src/utils/cache.rs), NOT the plugin name, and this plugin is also
-- registered as a preloader while the *built-in* `pdf` plugin may have already
-- precached a white image at that path. The dark render therefore goes to
-- "<cache>-dark", so a stale white page can never be shown by mistake.

local M = {}

--- Is the pane we are drawing on dark?
local function is_dark()
	local ok, light = pcall(function() return rt.term.light() end)
	if ok and type(light) == "boolean" then
		return not light
	end

	local out = Command("defaults"):arg({ "read", "-g", "AppleInterfaceStyle" }):output()
	return out ~= nil and out.status.success and out.stdout:find("Dark") ~= nil
end

--- The built-in cache path in light mode, our own suffixed path in dark mode.
local function cache_path(job, dark)
	local base = ya.file_cache(job)
	if not base then
		return nil
	end
	return dark and Url(tostring(base) .. "-dark") or base
end

function M:peek(job)
	local start, dark = os.clock(), is_dark()
	local cache = cache_path(job, dark)
	if not cache then
		return
	end

	local ok, err, bound = self:preload(job, dark, cache)
	if bound and bound > 0 then
		return ya.emit("peek", { bound - 1, only_if = job.file.url, upper_bound = true })
	elseif not ok or err then
		return ya.preview_widget(job, err)
	end

	ya.sleep(math.max(0, rt.preview.image_delay / 1000 + start - os.clock()))

	local _, err = ya.image_show(cache, job.area)
	ya.preview_widget(job, err)
end

function M:seek(job)
	local h = cx.active.current.hovered
	if h and h.url == job.file.url then
		local step = ya.clamp(-1, job.units, 1)
		ya.emit("peek", { math.max(0, cx.active.preview.skip + step), only_if = job.file.url })
	end
end

--- Render the page and (in dark mode) invert it. Also the entry point when yazi
--- calls this plugin as a preloader, in which case only `job` is passed.
function M:preload(job, dark, cache)
	if dark == nil then
		dark = is_dark()
	end
	cache = cache or cache_path(job, dark)
	if not cache or fs.cha(cache) then
		return true
	end

	local raw = Url(tostring(cache) .. ".jpg")

	-- stylua: ignore
	local output, err = Command("pdftoppm")
		:arg({
			"-f", job.skip + 1,
			"-l", job.skip + 1,
			"-singlefile",
			"-jpeg", "-jpegopt", "quality=" .. rt.preview.image_quality,
			tostring(job.file.path), tostring(cache),
		})
		:output()

	if not output then
		return true, Err("Failed to start `pdftoppm`, error: %s", err)
	elseif not output.status.success then
		local pages = job.skip > 0 and tonumber(output.stderr:match("the last page %((%d+)%)"))
		return true, Err("Failed to convert PDF to image, stderr: %s", output.stderr), pages
	end

	if dark then
		-- stylua: ignore
		local invert, ierr = Command("magick")
			:arg({ tostring(raw), "-negate", "-modulate", "100,100,200", tostring(raw) })
			:output()

		if not invert then
			return true, Err("Failed to start `magick` (ImageMagick), error: %s", ierr)
		elseif not invert.status.success then
			return true, Err("Failed to invert PDF page, stderr: %s", invert.stderr)
		end
	end

	return ya.image_precache(raw, cache)
end

return M
