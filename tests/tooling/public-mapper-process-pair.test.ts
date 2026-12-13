import assert from "node:assert/strict";
import { join, posix } from "node:path";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { publicMapperProcessFixture } from "../../tools/benchmarks/scripts/public-mapper-process-fixture.ts";
import {
  assertProcessCoverage,
  negativeProcessSource,
  PROCESS_CONTROL_KINDS,
} from "../../tools/benchmarks/scripts/public-mapper-process-controls.ts";
import { assertCleanProcess } from "../../tools/benchmarks/scripts/public-mapper-process-check.ts";
import { observePublicCommand } from "../../tools/benchmarks/scripts/public-mapper-process-observe.ts";
import {
  processRoleOrder,
  publicProcessRounds,
} from "../../tools/benchmarks/scripts/public-mapper-process-pair.ts";
import {
  publishedVersion,
  inputDigest,
} from "../../tools/benchmarks/scripts/public-mapper-process-install.ts";

test("the owned workload covers 1473 distinct SFCs with 60 independent programs", () => {
  const fixture = publicMapperProcessFixture();
  const sources = [...fixture.files.keys()].filter((file) => file.endsWith(".vue")).sort();
  assert.equal(sources.length, 1473);
  assert.equal(fixture.projects.length, 60);
  assert.equal(fixture.setupCount, 168);
  assert.equal(fixture.optionsCount, 1305);
  const covered = [...new Set(fixture.projects.flatMap((project) => project.sfcs))].sort();
  assert.deepEqual(covered, sources);
  assert.equal(new Set(sources.map((file) => fixture.files.get(file))).size, 1473);
  for (const project of fixture.projects) {
    assert.equal(new Set(project.sfcs).size, project.sfcs.length);
    assert.equal(project.sfcs.length, project.local.length + 1);
    const config = JSON.parse(fixture.files.get(project.config)!);
    assert.deepEqual(config.include, ["src/**/*.vue"]);
    assert.deepEqual(config.contentMappers, [{ package: "vize", extensions: [".vue"] }]);
    const primary = JSON.parse(fixture.files.get(project.primaryConfig)!);
    assert.equal(primary.contentMappers, undefined);
    assert.deepEqual(primary.include, config.include);
    for (const file of project.local) assert(file.startsWith(`packages/${project.id}/src/`));
  }
  const base = JSON.parse(fixture.files.get("tsconfig.json")!);
  assert.equal(base.compilerOptions.strict, true);
  assert.equal(base.compilerOptions.noEmit, true);
  assert.equal(base.compilerOptions.noCheck, undefined);
  assert.equal(base.compilerOptions.composite, undefined);
  assert.equal(base.contentMappers, undefined);
});

test("script, template and component-prop controls change the intended source", () => {
  const fixture = publicMapperProcessFixture(80, 15, 2);
  for (const project of [fixture.projects[0]!, fixture.projects[2]!, fixture.projects[11]!]) {
    const source = fixture.files.get(project.local.at(-1)!)!;
    for (const kind of PROCESS_CONTROL_KINDS) {
      const changed = negativeProcessSource(source, kind);
      assert.notEqual(changed, source);
      assert.equal(changed.split("</script>").length, 2);
      assert.equal(changed.split("</template>").length, 2);
    }
    assert.equal(fixture.files.get(project.local.at(-1)!), source);
  }
  assert.throws(() => negativeProcessSource("", "script"));
});

test("source coverage rejects a missing tail, duplicates and extra SFCs", () => {
  const expected = ["packages/p000/src/App.vue", "shared/Shared.vue"];
  const output = "/fixture/packages/p000/src/App.vue\n/fixture/shared/Shared.vue\n/lib/lib.d.ts\n";
  assert.deepEqual(assertProcessCoverage(output, "/fixture/packages/p000", "/fixture", expected), {
    programFiles: 3,
    sfcs: expected,
  });
  for (const invalid of [
    "",
    output.replace("/fixture/shared/Shared.vue\n", ""),
    output + "/fixture/shared/Shared.vue\n",
    output + "/fixture/extra.vue\n",
  ]) {
    assert.throws(() =>
      assertProcessCoverage(invalid, "/fixture/packages/p000", "/fixture", expected),
    );
  }
});

test("owned relative imports resolve within the captured input set", () => {
  const fixture = publicMapperProcessFixture(17, 4, 3);
  for (const [file, source] of fixture.files) {
    for (const match of source.matchAll(/from '([.][^']+)'/gu)) {
      const target = posix.normalize(posix.join(posix.dirname(file), match[1]!));
      assert(fixture.files.has(target) || fixture.files.has(target + ".ts"), `${file}: ${target}`);
    }
  }
  assert.deepEqual(publicMapperProcessFixture(17, 4, 3), fixture);
});

test("invalid workload sizes fail before allocating source programs", () => {
  for (const [sfcs, projects, rows] of [
    [60, 60, 1],
    [100, 0, 1],
    [1000, 101, 1],
    [5001, 60, 1],
    [100, 2, 0],
    [100, 2, 201],
    [100.5, 2, 1],
  ]) {
    assert.throws(() => publicMapperProcessFixture(sfcs, projects, rows));
  }
});

test("public versions and run counts reject ranges, tags and unbounded repetitions", () => {
  assert.equal(publishedVersion("0.902.0"), "0.902.0");
  for (const version of [
    "latest",
    "^0.902.0",
    "0.902.0-beta.1",
    "../package",
    "0.902.0 --ignore-scripts",
  ]) {
    assert.throws(() => publishedVersion(version));
  }
  assert.equal(publicProcessRounds("3"), 3);
  for (const count of ["0", "11", "999", "1.5", "-1"])
    assert.throws(() => publicProcessRounds(count));
});

test("each replicate balances both role orders and input identity ignores map insertion order", () => {
  for (let round = 0; round < 4; round++) {
    const order = processRoleOrder(round);
    assert.equal(order.filter((role) => role === "base").length, 2);
    assert.equal(order.filter((role) => role === "head").length, 2);
    assert.deepEqual(order.slice(0, 2), [...order.slice(2)].reverse());
  }
  assert.equal(
    inputDigest(
      new Map([
        ["b", "second"],
        ["a", "first"],
      ]),
    ),
    inputDigest(
      new Map([
        ["a", "first"],
        ["b", "second"],
      ]),
    ),
  );
  assert.notEqual(inputDigest(new Map([["a", "first"]])), inputDigest(new Map([["a", "changed"]])));
});

test("real nonzero processes retain complete binary streams and cannot qualify as clean", (t) => {
  const root = mkdtempSync(join(tmpdir(), "vize-public-process-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stdout = Buffer.from("型 🚀\n");
  const stderr = Buffer.from([0, 255, 1]);
  const fixture = fileURLToPath(
    new URL("./fixtures/typecheck-cold-pair-packets/producer.cjs", import.meta.url),
  );
  const command = [process.execPath, fixture, stdout.toString("base64"), stderr.toString("base64")];
  const observations = [0, 1].map(() =>
    observePublicCommand(command, root, root, "base", "same-tag", "warm"),
  );
  assert.notEqual(observations[0]!.packet.manifest, observations[1]!.packet.manifest);
  for (const observed of observations) {
    assert.equal(observed.status, 1);
    assert.deepEqual(readFileSync(join(root, observed.packet.stdout.path)), stdout);
    assert.deepEqual(readFileSync(join(root, observed.packet.stderr.path)), stderr);
    const manifest = JSON.parse(readFileSync(join(root, observed.packet.manifest), "utf8"));
    assert.deepEqual(manifest.command, command);
    assert.equal(manifest.exitCode, 1);
    assert.throws(() => assertCleanProcess({ ...observed, diagnostics: [] }));
  }
  assert.throws(() => assertCleanProcess({ status: 0, stderr, diagnostics: [] }));
  assert.throws(() =>
    assertCleanProcess({ status: 0, stderr: Buffer.alloc(0), diagnostics: ["unexpected"] }),
  );
});

test("a process that cannot start retains its failed invocation before rejection", (t) => {
  const root = mkdtempSync(join(tmpdir(), "vize-public-process-missing-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const command = [join(root, "nonexistent")];
  assert.throws(() => observePublicCommand(command, root, root, "head", "missing", "seed"));
  const packets = readdirSync(join(root, "packets"));
  assert.equal(packets.length, 1);
  const manifest = JSON.parse(
    readFileSync(join(root, "packets", packets[0]!, "manifest.json"), "utf8"),
  );
  assert.deepEqual(manifest.command, command);
  assert.equal(manifest.exitCode, -1);
  assert.equal(manifest.stdout.bytes, 0);
});
