-- Preview data files as tables through the duckdb CLI.
--
-- Replaces the community wylie102/duckdb.yazi plugin, whose peek/preload
-- state machine errors on yazi 26.9.1 ("attempt to index a nil value") and
-- then silently falls back to the plain-text preview. This keeps the useful
-- part: run duckdb -box over the hovered file and draw its output.
local M = {}

local MAX_COL_LIMIT = 1000

local function quote(path)
	return "'" .. path:gsub("'", "''") .. "'"
end

local function query_for(path, limit, offset)
	local ext = path:match("%.([%w]+)$")
	ext = ext and ext:lower() or ""

	if ext == "db" or ext == "duckdb" then
		return nil, path
	elseif ext == "parquet" then
		return string.format("SELECT * FROM read_parquet(%s) LIMIT %d OFFSET %d", quote(path), limit, offset)
	elseif ext == "xlsx" then
		return string.format(
			"INSTALL spatial; LOAD spatial; SELECT * FROM st_read(%s) LIMIT %d OFFSET %d",
			quote(path),
			limit,
			offset
		)
	end
	return string.format("SELECT * FROM read_csv_auto(%s) LIMIT %d OFFSET %d", quote(path), limit, offset)
end

function M:peek(job)
	local path = tostring(job.file.path)
	local limit = math.min(MAX_COL_LIMIT, math.max(1, (job.area and job.area.h or 20)))
	local offset = math.max(0, job.skip or 0)

	local query, dbpath = query_for(path, limit, offset)
	local args = { "-box" }
	if dbpath then
		table.insert(args, dbpath)
		table.insert(args, "-c")
		table.insert(args, "SHOW TABLES")
	else
		table.insert(args, "-c")
		table.insert(args, query)
	end

	local child = Command("duckdb"):arg(args):stdout(Command.PIPED):stderr(Command.PIPED):spawn()
	if not child then
		ya.preview_widget(job, { ui.Text.parse("duckdb: could not start the CLI"):area(job.area) })
		return
	end

	local out = child:wait_with_output()
	local text
	if not out or out.status.code ~= 0 then
		text = (out and (out.stderr ~= "" and out.stderr or out.stdout)) or "duckdb failed"
	else
		text = out.stdout
		if text == "" then
			text = (out.stderr ~= "" and out.stderr) or "[no rows]"
		end
	end
	ya.preview_widget(job, { ui.Text.parse(text:gsub("\r", "")):area(job.area) })
end

function M:seek(job)
	local step = ya.clamp(-1, job.units or 1, 1)
	local skip = math.max(0, (cx.active.preview.skip or 0) + step)
	ya.emit("peek", { skip, only_if = job.file.url })
end

return M
