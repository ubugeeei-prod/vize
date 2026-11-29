import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  authority,
  git,
  runtimeName,
} from "../../../tools/support/release/native-runtime/authority.ts";

interface Step {
  name?: string;
  uses?: string;
  if?: string;
  "continue-on-error"?: boolean;
  with?: Record<string, string>;
}
interface Job {
  needs: string | string[];
  if?: string;
  "continue-on-error"?: boolean;
  steps: Step[];
}
export interface NativeRuntimeReleaseWorkflow {
  env: { RELEASE_JS_PACKAGES: string };
  jobs: Record<string, Job>;
}

// Live SDK ownership extends the published inventory; archived Babel documents stay exact.
const selected = authority();
const tagCondition =
  "always() && needs.version.result == 'success' && needs.version.outputs.ref != '' && " +
  "needs.smoke.result == 'success' && needs.smoke-glibc-floor.result == 'success' && " +
  "needs.smoke-editor-artifacts.result == 'success' && needs.build-cli.result == 'success' && " +
  "needs.build-editor-extensions.result == 'success' && " +
  "(needs.version.outputs.native_runtime != 'true' || needs.smoke-native-runtime.result == 'success')";

/** Every ordinary smoke package remains; the sole extra package needs its real producer and tag gate. */
export function assertNativeRuntimeReleaseInventory(
  ordinary: readonly string[],
  source: string,
): void {
  assert.equal(selected.directory, "npm/native-runtime", "the live source must publish its SDK");
  const manifest = JSON.parse(
    git(["show", `${selected.source}:${selected.directory}/package.json`]).toString(),
  ) as { name: string; metadata: { vize: { stability: string; channel: string } } };
  assert.equal(manifest.name, runtimeName);
  assert.equal(manifest.metadata.vize.stability, "experimental");
  assert.equal(manifest.metadata.vize.channel, "early");
  assert.deepEqual(
    source.split("\n").filter((line) => line.startsWith("  RELEASE_JS_PACKAGES: ")),
    [`  RELEASE_JS_PACKAGES: ${selected.directories.join(" ")}`],
    "the complete raw inventory stays bound to its immutable source",
  );
  const release = parse(source) as NativeRuntimeReleaseWorkflow;
  assert.deepEqual(release.env.RELEASE_JS_PACKAGES.split(" "), selected.directories);
  assert.equal(selected.directories.length, ordinary.length + 1);
  assert.deepEqual(
    ordinary,
    selected.directories.filter((directory) => directory !== selected.directory),
    "every ordinary package retains its original order; only the owned SDK has another producer",
  );
  const native = release.jobs["build-native"];
  assert.equal(native.needs, "version");
  assert.equal(native.if, "needs.version.outputs.ref != ''");
  assert.equal(native["continue-on-error"], undefined);
  const producer = native.steps.filter(
    (step) => step.uses === "./.github/actions/build-native-runtime",
  );
  assert.deepEqual(producer, [
    {
      name: "Build experimental npm runtime with this exact Linux GNU compiler",
      if: "matrix.settings.target == 'x86_64-unknown-linux-gnu' && needs.version.outputs.native_runtime == 'true'",
      uses: "./.github/actions/build-native-runtime",
      with: {
        "native-receipt": ".artifacts/vize-native/build-receipt.x86_64-unknown-linux-gnu.json",
      },
    },
  ]);
  const index = native.steps.indexOf(producer[0]!);
  assert.equal(native.steps[index - 1]?.uses, "./.github/actions/build-release-native");
  assert.equal(native.steps[index - 1]?.if, undefined);
  assert.equal(native.steps[index - 1]?.["continue-on-error"], undefined);
  const installed = release.jobs["smoke-native-runtime"];
  assert.deepEqual(installed.needs, ["version", "build-native"]);
  assert.equal(
    installed.if,
    "needs.version.outputs.ref != '' && needs.version.outputs.native_runtime == 'true'",
  );
  assert.equal(installed["continue-on-error"], undefined);
  assert.deepEqual(
    installed.steps.filter((step) => step.uses === "./.github/actions/qualify-native-runtime"),
    [
      {
        uses: "./.github/actions/qualify-native-runtime",
        with: { "application-compiler-artifact": "bindings-aarch64-apple-darwin" },
      },
    ],
  );
  const tag = release.jobs.tag;
  assert(Array.isArray(tag.needs));
  assert(tag.needs.includes("smoke-native-runtime"));
  assert.equal(tag.if, tagCondition);
  assert.equal(tag["continue-on-error"], undefined);
}
