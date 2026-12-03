/** Authenticate actual Linux provider bytes separately from local-host binaries. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fatalUtf8, object, parseJson, sha } from "./protocol.ts";
export function verifyProviderBytes(
  binary: Buffer,
  manifestBytes: Buffer,
  pin: Record<string, unknown>,
  corsaSha256: string,
): unknown {
  const manifest = object(parseJson(fatalUtf8(manifestBytes)));
  assert.equal(pin.packageName, "@typescript/typescript-linux-x64");
  assert.equal(pin.packageVersion, "7.0.2");
  assert.deepEqual(pin.os, ["linux"]);
  assert.deepEqual(pin.cpu, ["x64"]);
  assert.equal(manifest.name, pin.packageName);
  assert.equal(manifest.version, pin.packageVersion);
  assert.deepEqual(manifest.os, pin.os);
  assert.deepEqual(manifest.cpu, pin.cpu);
  assert.equal(sha(manifestBytes), pin.packageJsonSha256);
  assert.equal(sha(binary), pin.binarySha256);
  assert.equal(sha(binary), corsaSha256);
  assert.equal(binary.length, pin.binaryBytes);
  assert.equal(binary.subarray(0, 4).toString("hex"), "7f454c46");
  assert.equal(binary[4], 2);
  assert.equal(binary[5], 1);
  assert.equal(binary.readUInt16LE(18), 62);
  return {
    packageName: manifest.name,
    packageVersion: manifest.version,
    os: manifest.os,
    cpu: manifest.cpu,
    binarySha256: sha(binary),
    binaryBytes: binary.length,
    packageJsonSha256: sha(manifestBytes),
    format: "ELF64 little-endian x86_64",
  };
}
export function verifyHostedProvider(
  binary: string,
  pin: Record<string, unknown>,
  corsaSha256: string,
  expectedVersion: string,
  retainedVersion?: string,
): unknown {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const identity = verifyProviderBytes(
    fs.readFileSync(binary),
    fs.readFileSync(path.resolve(path.dirname(binary), "../package.json")),
    pin,
    corsaSha256,
  );
  const version =
    retainedVersion ?? execFileSync(binary, ["--version"], { encoding: "utf8" }).trim();
  assert.equal(version, expectedVersion);
  return { identity, version, versionCommand: [binary, "--version"] };
}
