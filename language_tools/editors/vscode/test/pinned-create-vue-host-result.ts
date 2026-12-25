import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

interface ServerInfo {
  readonly extensionVersion: string;
  readonly path: string;
  readonly source: string;
  readonly status: string;
  readonly version: string;
}

export type PinnedCreateVueHostResult = typeof expectedResult & {
  readonly serverInfo: ServerInfo;
};

const expectedResult = {
  brokenDiagnostics: [
    {
      code: 2322,
      message: "Type 'string' is not assignable to type 'number'.",
      range: [1, 6, 1, 11],
      severity: 0,
      source: "vize/types",
    },
  ],
  documentDirty: true,
  extensionActive: true,
  fixtureId: "create-vue",
  repairedDiagnostics: [],
  schemaVersion: 1,
};

export function readPinnedCreateVueHostResult(
  resultPath: string,
  expectedServerPath: string,
): PinnedCreateVueHostResult {
  assert.ok(fs.existsSync(resultPath), `packaged host did not write its result: ${resultPath}`);
  const actual = JSON.parse(fs.readFileSync(resultPath, "utf8")) as PinnedCreateVueHostResult;
  assertServerInfo(actual.serverInfo, expectedServerPath);
  assert.deepEqual(actual, { ...expectedResult, serverInfo: actual.serverInfo });
  return actual;
}

function assertServerInfo(serverInfo: ServerInfo, expectedServerPath: string): void {
  assert.equal(serverInfo?.source, "configured");
  assert.equal(serverInfo?.status, "ready");
  assert.equal(typeof serverInfo?.path, "string");
  assert.ok(path.isAbsolute(serverInfo.path), "selected server path must be absolute");
  assert.ok(fs.existsSync(serverInfo.path), `selected server path must exist: ${serverInfo.path}`);
  assert.equal(typeof expectedServerPath, "string", "configured real server path must be recorded");
  assert.ok(path.isAbsolute(expectedServerPath), "configured real server path must be absolute");
  assert.equal(
    fs.realpathSync(serverInfo.path),
    fs.realpathSync(expectedServerPath),
    "selected server path must match the configured real server",
  );
  assert.deepEqual(Object.keys(serverInfo).sort(), [
    "extensionVersion",
    "path",
    "source",
    "status",
    "version",
  ]);
  assert.equal(typeof serverInfo?.version, "string");
  assert.equal(typeof serverInfo?.extensionVersion, "string");
  assert.match(serverInfo.version, /^\d+\.\d+\.\d+(?:[-+][^\s]+)?$/);
  assert.ok(
    [serverInfo.extensionVersion, `${serverInfo.extensionVersion}-dev`].includes(
      serverInfo.version,
    ),
    "selected server version must match extension version",
  );
}
