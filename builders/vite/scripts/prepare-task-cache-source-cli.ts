import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  expectedBuildIdentity,
  validateBuildReceipt,
} from "../../../../tests/differential/build-receipt.ts";
import {
  CLI_MEMBERS,
  regularMember,
  sharedOracleAuthority,
} from "../../../../tools/support/compat/github/source-cli-identity.ts";

export function taskCacheSourceBinarySha256(root: string, sourceCli: string): string {
  assert.equal(sourceCli, path.join(root, CLI_MEMBERS[0]), "same restored source CLI path");
  const producer = sharedOracleAuthority(root, path.join(root, CLI_MEMBERS[2]));
  assert.ok(producer, "authenticated same-run source producer is required");
  for (const member of CLI_MEMBERS.slice(0, 2)) {
    assert.deepEqual(
      producer.members.find((entry) => entry.path === member),
      regularMember(root, member),
      "task-cache source member identity changed",
    );
  }
  const receipt: unknown = JSON.parse(fs.readFileSync(path.join(root, CLI_MEMBERS[1]), "utf8"));
  validateBuildReceipt(receipt, expectedBuildIdentity(root));
  return receipt.binarySha256;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
  const sourceCli = process.env.VIZE_TASK_CACHE_SOURCE_CLI;
  assert.ok(sourceCli, "same restored source CLI is required");
  const digest = taskCacheSourceBinarySha256(root, sourceCli);
  assert.ok(process.env.GITHUB_ENV);
  fs.appendFileSync(process.env.GITHUB_ENV, `VIZE_TASK_CACHE_SOURCE_BINARY_SHA256=${digest}\n`);
}
