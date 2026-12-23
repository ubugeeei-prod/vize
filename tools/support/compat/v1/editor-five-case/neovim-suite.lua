-- Runs inside headless Neovim with the packaged plugin. It types the planned
-- edits into real buffers and reports the diagnostics that Neovim shows.
local function read(file)
  local handle = io.open(file, "rb")
  if handle == nil then
    return ""
  end
  local text = handle:read("*a")
  handle:close()
  return text
end

local plan = vim.json.decode(read(os.getenv("V1_EDITOR_PLAN")))
local timeout = 60000
local report = { editor = (tostring(vim.version()):gsub("%+.*", "")), files = {}, failure = vim.NIL }

local function wait_for(label, probe)
  assert(vim.wait(timeout, probe, 20), "timed out waiting for " .. label)
end

local function client()
  local clients = vim.lsp.get_clients({ name = "vize", bufnr = 0 })
  assert(#clients == 1, "expected one vize client, found " .. #clients)
  return clients[1]
end

local function request(method, params)
  local response, err = client():request_sync(method, params, timeout, 0)
  assert(err == nil and response ~= nil and response.err == nil, method .. " failed: " .. vim.inspect(err or response))
  return response.result
end

local function text()
  local ending = vim.bo.fileformat == "dos" and "\r\n" or "\n"
  local lines = vim.api.nvim_buf_get_lines(0, 0, -1, true)
  return table.concat(lines, ending) .. (vim.bo.endofline and ending or "")
end

local function line_at(row)
  return vim.api.nvim_buf_get_lines(0, row, row + 1, true)[1]
end

-- Neovim counts bytes; the protocol counts UTF-16 code units.
local function to_utf16(row, column)
  return { line = row, character = vim.str_utfindex(line_at(row), "utf-16", column) }
end
local function to_bytes(position)
  return vim.str_byteindex(line_at(position.line), "utf-16", position.character)
end

-- What Neovim shows at its own positions, in the terms of the protocol.
local function shown()
  return vim.tbl_map(function(item)
    local sent = vim.tbl_get(item, "user_data", "lsp") or {}
    return {
      range = { start = to_utf16(item.lnum, item.col), ["end"] = to_utf16(item.end_lnum, item.end_col) },
      severity = item.severity,
      code = item.code,
      codeDescription = sent.codeDescription,
      source = item.source,
      message = item.message,
      tags = sent.tags,
      relatedInformation = sent.relatedInformation,
    }
  end, vim.diagnostic.get(0))
end

local function hover()
  for row, line in ipairs(vim.api.nvim_buf_get_lines(0, 0, -1, true)) do
    if line:find("@shared/label", 1, true) then
      vim.api.nvim_win_set_cursor(0, { row, (line:find("label", 1, true)) })
      local answer = request("textDocument/hover", vim.lsp.util.make_position_params(0, client().offset_encoding))
      return answer and answer.contents and answer.contents.value or vim.NIL
    end
  end
  error("the document has no alias import")
end

local function look()
  -- Any request sends the pending edits first.
  request("textDocument/documentSymbol", { textDocument = vim.lsp.util.make_text_document_params(0) })
  local uri = vim.uri_from_bufnr(0)
  local version = vim.lsp.util.buf_versions[vim.api.nvim_get_current_buf()]
  local sent = ("sent collected diagnostics for %s version %d\n"):format(uri, version)
  wait_for("the result for " .. uri .. " version " .. version, function()
    return read(plan.log):find(sent, 1, true) ~= nil
  end)
  -- The answer to a later request follows every queued publication.
  local contents = hover()
  vim.wait(250)
  return {
    uri = uri,
    version = version,
    text = text(),
    language = vim.bo.filetype,
    hover = contents,
    diagnostics = shown(),
  }
end

local function play(file, edits)
  local saved = read(file)
  vim.cmd.edit(vim.fn.fnameescape(file))
  wait_for("the client", function()
    return #vim.lsp.get_clients({ name = "vize", bufnr = 0 }) == 1 and client().initialized
  end)
  local looks = { look() }
  for _, edit in ipairs(edits) do
    local first, last = edit.range.start, edit.range["end"]
    vim.api.nvim_buf_set_text(
      0,
      first.line,
      to_bytes(first),
      last.line,
      to_bytes(last),
      vim.split(edit.text, "\r?\n")
    )
    table.insert(looks, look())
  end
  assert(read(file) == saved, "an edit was saved: " .. file)
  table.insert(report.files, looks)
  vim.cmd("enew!")
end

local ok, err = xpcall(function()
  require("vize").setup({ init_options = require("vize.config").profile("recommended") })
  vim.cmd("filetype on")
  vim.o.hidden = true
  local id
  for _, entry in ipairs(plan.files) do
    play(entry.file, entry.edits)
    id = vim.lsp.get_clients({ name = "vize" })[1].id
  end
  -- What `:lsp stop` runs: shutdown, exit, and the end of the process.
  vim.lsp.get_client_by_id(id):stop()
  wait_for("the server to exit", function()
    return vim.lsp.get_client_by_id(id) == nil
  end)
end, debug.traceback)
if not ok then
  report.failure = tostring(err)
end
local handle = assert(io.open(plan.output, "w"))
handle:write(vim.json.encode(report))
handle:close()
vim.cmd(ok and "qall!" or "cquit 1")
