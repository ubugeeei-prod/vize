import { readAutomationPrograms } from "../support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

type Step = {
  env?: Record<string, string>;
  id?: string;
  run?: string;
  uses?: string;
  with?: Record<string, unknown>;
};

type Job = {
  env?: Record<string, string>;
  outputs?: Record<string, string>;
  steps?: Step[];
};

const release = parse(readAutomationPrograms(".github", "workflows", "release.yml")) as {
  jobs: Record<string, Job>;
};
const verify = parse(readAutomationPrograms(".github", "workflows", "release-verify.yml")) as {
  jobs: Record<string, Job>;
};

test("release derives prerelease metadata from the stamped version", () => {
  const version = release.jobs.version;
  assert.equal(version.outputs?.channel, "${{ steps.channel.outputs.channel }}");
  assert.equal(version.outputs?.prerelease, "${{ steps.channel.outputs.prerelease }}");
  assert.equal(version.outputs?.make_latest, "${{ steps.channel.outputs.make_latest }}");

  const channel = version.steps?.find((step) => step.id === "channel");
  assert.equal(
    channel?.env?.RELEASE_VERSION,
    "${{ steps.resume.outputs.version || steps.cut.outputs.version }}",
  );
  assert.match(String(channel?.run), /\.x\/commands\/release\/npm\/tag\.ts/u);
  assert.match(String(channel?.run), /npm_tag=\$npm_tag/u);
  assert.match(String(channel?.run), /channel=\$channel/u);
  assert.match(String(channel?.run), /prerelease=(?:true|false)/u);
  assert.match(String(channel?.run), /make_latest=(?:true|false)/u);
});

test("release verification accepts stable and prerelease versions", () => {
  const steps = (verify.jobs["verify-npm"].steps ?? []).map((step) => step.run ?? "").join("\n");
  const versionPattern = /\[\[ "\$RELEASE_VERSION" =~ (\^.*\$) \]\]/u.exec(steps)?.[1];
  assert.ok(versionPattern);

  const releaseVersion = new RegExp(versionPattern);
  for (const version of ["1.0.0", "1.0.0-alpha", "1.0.0-alpha.1", "2.3.4-rc.12"])
    assert.match(version, releaseVersion);
  for (const version of ["v1.0.0", "1.0", "1.0.0-", "1.0.0-alpha..1"])
    assert.doesNotMatch(version, releaseVersion);
});

test("the prerelease channel reaches editors and GitHub Release", () => {
  for (const name of [
    "publish-vscode",
    "publish-open-vsx",
    "publish-vscode-platforms",
    "publish-open-vsx-platforms",
  ]) {
    assert.equal(release.jobs[name].env?.NPM_TAG, "${{ needs.version.outputs.channel }}", name);
  }

  const create = release.jobs["github-release-draft"].steps?.find(
    (step) => step.id === "draft-release",
  );
  assert.equal(create?.env?.RELEASE_PRERELEASE, "${{ needs.version.outputs.prerelease }}");
  assert.match(create?.run ?? "", /\$VIZE_CI_FILES\/upload-assets\.ts/u);
  const publish = release.jobs["github-release"].steps?.find(
    (step) => step.env?.RELEASE_MAKE_LATEST != null,
  );
  assert.equal(publish?.env?.RELEASE_MAKE_LATEST, "${{ needs.version.outputs.make_latest }}");
});
