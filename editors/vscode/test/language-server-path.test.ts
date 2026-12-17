import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { languageServerName, languageServerPath } from "../src/server-command.ts";

void test("a native vize starts the vize-lsp beside it, through links", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-lsp-path-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const release = path.join(dir, "release");
  fs.mkdirSync(release);
  const vize = path.join(release, "vize");
  fs.writeFileSync(vize, "");
  assert.equal(languageServerPath(vize, "linux"), undefined, "an older release has no vize-lsp");

  const server = path.join(release, languageServerName("linux"));
  fs.writeFileSync(server, "");
  assert.equal(languageServerPath(vize, "linux"), fs.realpathSync(server));
  if (process.platform !== "win32") {
    const link = path.join(dir, "vize");
    fs.symlinkSync(vize, link);
    assert.equal(languageServerPath(link, "linux"), fs.realpathSync(server));
  }
  assert.equal(languageServerPath(path.join(dir, "missing"), "linux"), undefined);
  assert.equal(languageServerName("win32"), "vize-lsp.exe");
});
