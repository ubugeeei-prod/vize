/** Retain complete owner observations; hashes identify bytes, never grant acceptance. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  decodeUtf8,
  fileIdentity,
  inside,
  readBounded,
  record,
  requireThat,
  save,
} from "./capture-callable-props-source.ts";
import type { CallableOwner } from "./capture-callable-props-owners.ts";

const hash = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
export interface SnapshotObservation {
  path: string;
  origin: string;
  identity: ReturnType<typeof fileIdentity> | null;
  drift: boolean;
  observed: boolean;
}
export function finalizeOwnerObservations(
  rows: readonly SnapshotObservation[],
  ownerPassed: boolean,
  failures: readonly string[],
) {
  const completeOwner = ownerPassed && failures.length === 0;
  const observations = rows.map((row) =>
    !completeOwner && row.origin === "reference-matched-by-complete-owner"
      ? { ...row, origin: "unobserved-reference", identity: null, observed: false }
      : row,
  );
  return { completeOwner, observations };
}
export function snapshotBody(data: Buffer): string {
  const text = decodeUtf8(data);
  requireThat(text.startsWith("---\n"), "snapshot-header-required");
  const at = text.indexOf("\n---\n", 4);
  requireThat(at > 0, "snapshot-header-incomplete");
  return text.slice(at + 5);
}
export function executedOne(owner: CallableOwner, stdout: string): boolean {
  if (owner.cohort === "ecosystem-products") {
    const rows = stdout
      .split("\n")
      .filter((line) =>
        /^\s*(?:not )?ok \d+ - vize check does not crash and snapshot matches(?:\s+#.*)?$/u.test(
          line,
        ),
      );
    return rows.length === 1 && !rows[0]!.includes("# SKIP");
  }
  const match = /test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;/u.exec(
    stdout,
  );
  return !!match && Number(match[1]) + Number(match[2]) === 1 && match[3] === "0";
}
export function stagePending(root: string, output: string, paths: readonly string[]) {
  const staged: { path: string; identity: ReturnType<typeof fileIdentity> }[] = [];
  for (const file of paths) {
    const pending = path.join(root, file + ".new");
    if (!fs.existsSync(pending)) continue;
    const identity = fileIdentity(pending),
      target = path.join(output, "preexisting", file + ".new");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(pending, target);
    staged.push({ path: file + ".new", identity });
  }
  return staged;
}
export function retainFile(source: string, destination: string) {
  const identity = fileIdentity(source);
  requireThat(identity.bytes <= 32 * 1024 * 1024, "packet-byte-limit");
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  const fd = fs.openSync(destination, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  requireThat(
    JSON.stringify(fileIdentity(destination)) === JSON.stringify(identity),
    "retained-packet-changed",
  );
  return identity;
}
export function observeSnapshot(
  root: string,
  output: string,
  target: { path: string; bytes: number; sha256: string },
  completeOwner: boolean,
  rawUnitCode?: string,
): SnapshotObservation {
  const reference = fileIdentity(path.join(root, target.path));
  requireThat(
    reference.bytes === target.bytes && reference.sha256 === target.sha256,
    "formal-reference-changed",
  );
  const pending = path.join(root, target.path + ".new");
  if (fs.existsSync(pending)) {
    const destination = path.join(output, "observations", target.path + ".new");
    const identity = retainFile(pending, destination);
    snapshotBody(readBounded(destination));
    return {
      path: target.path,
      origin: "generated-pending-snapshot",
      identity,
      drift: true,
      observed: true,
    };
  }
  if (
    rawUnitCode !== undefined &&
    target.path.endsWith("__loose_is_listener_untyped_targets.snap")
  ) {
    const text = readBounded(path.join(root, target.path));
    const body = snapshotBody(text),
      headerBytes = text.length - Buffer.byteLength(body);
    const current = Buffer.concat([text.subarray(0, headerBytes), Buffer.from(rawUnitCode)]);
    const destination = path.join(output, "observations", target.path + ".raw-unit");
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, current, { flag: "wx" });
    return {
      path: target.path,
      origin: "actual-unit-before-golden-assertion",
      identity: fileIdentity(destination),
      drift: !current.equals(text),
      observed: true,
    };
  }
  return {
    path: target.path,
    origin: completeOwner ? "reference-matched-by-complete-owner" : "unobserved-reference",
    identity: completeOwner ? { bytes: target.bytes, sha256: target.sha256 } : null,
    drift: false,
    observed: completeOwner,
  };
}
export function validateListenerPacket(file: string): void {
  const packets: unknown = JSON.parse(decodeUtf8(readBounded(file)));
  requireThat(Array.isArray(packets) && packets.length === 28, "listener-packet-inventory");
  const expectedFiles = [
    "LooseTargets.vue",
    "HandlerValues.vue",
    "RefAndNames.vue",
    "TypedChild.vue",
    "ZeroChild.vue",
    "GenericChild.vue",
    "TypedParent.vue",
  ];
  let index = 0;
  for (const shared of [false, true])
    for (const name of expectedFiles)
      for (const unused of [false, true]) {
        const packet = record(packets[index++]);
        requireThat(
          packet.file === name &&
            packet.preserveUnused === unused &&
            (packet.sharedModule ?? false) === shared,
          "listener-packet-order",
        );
        requireThat(
          typeof packet.source === "string" &&
            packet.source.length > 0 &&
            packet.contract !== undefined,
          "listener-input-missing",
        );
        const transform = record(packet.transform);
        requireThat(
          typeof transform.text === "string" &&
            typeof transform.extension === "string" &&
            Array.isArray(transform.diagnostics),
          "listener-transform-incomplete",
        );
        requireThat(
          Array.isArray(transform.mappings) &&
            transform.mappings.every(
              (row) => Array.isArray(row) && row.length === 6 && row.every(Number.isSafeInteger),
            ),
          "listener-mapping-schema",
        );
        const directives = record(transform.diagnosticDirectives);
        requireThat(
          Array.isArray(directives.directives) &&
            directives.directives.every(
              (row) => Array.isArray(row) && row.length === 6 && row.every(Number.isSafeInteger),
            ),
          "listener-directive-schema",
        );
        requireThat(
          Array.isArray(directives.unusedExpectDirectiveDiagnostics),
          "listener-unused-directive-schema",
        );
        if (transform.semanticLinks !== undefined)
          requireThat(Array.isArray(transform.semanticLinks), "listener-semantic-link-schema");
      }
}
export function retainMaestro(output: string) {
  const root = path.join(output, "hooks", "maestro"),
    identities: Record<string, ReturnType<typeof fileIdentity>> = {};
  const fixtures = ["static-slot-name", "define-model", "parent-local-import"];
  const files = [
    "original.vue",
    "canon/text.ts",
    "canon/pre-rewrite-text.ts",
    "canon/mappings.txt",
    "canon/semantic-links.txt",
    "canon/import-map.txt",
    "canon/import-probes.txt",
    "content-mapper/text.ts",
    "content-mapper/mappings.txt",
    "content-mapper/semantic-links.txt",
    "content-mapper/diagnostics.txt",
    "content-mapper/authored-hits.txt",
    "maestro/text.txt",
    "maestro/mappings.txt",
    "maestro/authored-hits.txt",
  ];
  for (const fixture of fixtures) {
    for (const file of files)
      identities[fixture + "/" + file] = fileIdentity(path.join(root, fixture, file));
    const summary = decodeUtf8(readBounded(path.join(root, fixture, "maestro/text.txt"))).split(
      "\n",
    );
    requireThat(summary.length > 0 && summary.length <= 4, "maestro-document-inventory");
    for (const [index, line] of summary.entries()) {
      const row = line.split("|");
      requireThat(
        row.length === 4 && /^[0-9]+$/u.test(row[2]!) && /^[0-9a-f]{64}$/u.test(row[3]!),
        "maestro-document-summary",
      );
      const file = `${fixture}/maestro-document-${index}/text.ts`,
        identity = fileIdentity(path.join(root, file));
      requireThat(
        identity.bytes === Number(row[2]) && identity.sha256 === row[3],
        "maestro-document-not-authenticated",
      );
      identities[file] = identity;
    }
  }
  return identities;
}
export function unitCaptureFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  requireThat(fs.lstatSync(directory).isDirectory(), "foreign-unit-capture-directory");
  return fs
    .readdirSync(directory)
    .filter((file) => /^[0-9a-f]{64}-[0-9]+\.json$/u.test(file))
    .sort();
}
export function retainUnitRaw(
  directory: string,
  before: readonly string[],
  destination: string,
): string[] {
  const files = unitCaptureFiles(directory).filter((file) => !before.includes(file));
  requireThat(files.length <= 4, "unit-capture-byte-inventory-limit");
  const failures: string[] = [];
  for (const file of files) {
    try {
      const source = path.join(directory, file);
      requireThat(
        inside(fs.realpathSync(directory), fs.realpathSync(source)),
        "foreign-unit-capture-file",
      );
      retainFile(source, path.join(destination, file));
    } catch {
      failures.push(file);
    }
  }
  requireThat(failures.length === 0, "unit-raw-retention-incomplete");
  return files;
}
export function retainUnitCaptures(options: {
  directory: string;
  before: readonly string[];
  destination: string;
  expectedCount: number;
  productSource: string;
  eventSha: string;
  binarySha256: string;
  unitSha256: string;
  captureSha256: string;
}) {
  const files = retainUnitRaw(options.directory, options.before, options.destination);
  requireThat(files.length === options.expectedCount, "unit-capture-inventory");
  requireThat(
    /^[a-f0-9]{40}$/u.test(options.productSource) && /^[a-f0-9]{40}$/u.test(options.eventSha),
    "unit-capture-identity-context",
  );
  const codes: string[] = [];
  for (const file of files) {
    const sourcePath = path.join(options.destination, file);
    const packet = record(JSON.parse(decodeUtf8(readBounded(sourcePath)))),
      source = record(packet.source),
      binary = record(packet.binary);
    requireThat(
      packet.schema === "vize.canon.current-unit-projection.v1" && packet.qualification === false,
      "unit-capture-schema",
    );
    requireThat(
      source.head === options.eventSha &&
        source.compiledHead === options.eventSha &&
        source.unitSha256 === options.unitSha256 &&
        source.captureSha256 === options.captureSha256,
      "unit-capture-source",
    );
    requireThat(binary.sha256 === options.binarySha256, "unit-capture-binary");
    const input = record(packet.input);
    requireThat(
      typeof input.script === "string" &&
        typeof input.template === "string" &&
        input.scriptOffset === 0 &&
        input.templateOffset === 0 &&
        input.options === "VirtualTsOptions::default()" &&
        input.entry === "generate_virtual_ts_with_offsets",
      "unit-capture-input",
    );
    const inputBytes = JSON.stringify(input);
    requireThat(
      packet.inputSha256 === hash(inputBytes) && file.startsWith(String(packet.inputSha256) + "-"),
      "unit-capture-input-identity",
    );
    requireThat(
      source.unitPath === "crates/vize_canon/src/virtual_ts/loose_is_listener_tests.rs" &&
        source.runId === process.env.GITHUB_RUN_ID &&
        source.runAttempt === process.env.GITHUB_RUN_ATTEMPT,
      "unit-capture-run-identity",
    );
    requireThat(
      typeof packet.code === "string" &&
        packet.codeBytes === Buffer.byteLength(packet.code) &&
        packet.codeSha256 === hash(packet.code),
      "unit-capture-code",
    );
    codes.push(packet.code);
  }
  save(path.join(options.destination, "identity-roles.json"), {
    schema: "vize.currentUnitIdentityRoles.v1",
    qualified: false,
    expectedProductSha: options.productSource,
    expectedEventSha: options.eventSha,
    rawHeadRole:
      "GITHUB_SHA event environment at execution and compilation; not product Git identity",
    productCustody:
      "separate caller Git source boundary, Cargo artifact, binary and included source hashes",
  });
  return codes;
}

export function validateEcosystemPacket(file: string): void {
  const packet = record(JSON.parse(decodeUtf8(readBounded(file))));
  const files = [
    "src/ComposablesAndRouting.vue",
    "src/GraphAnd3D.vue",
    "src/MediaAndDataViz.vue",
    "src/NaiveUiOptionsApi.vue",
    "src/PrimeVueOptionsApi.vue",
    "src/UiLibraries.vue",
    "src/types.ts",
    "src/vendors/nuxt-ui-component.ts",
    "src/vendors/vue-select.ts",
  ];
  requireThat(
    Array.isArray(packet.files) &&
      packet.files.length === files.length &&
      packet.fileCount === files.length,
    "ecosystem-packet-inventory",
  );
  requireThat(
    Number.isSafeInteger(packet.errorCount) &&
      Number(packet.errorCount) >= 0 &&
      Number.isSafeInteger(packet.warningCount) &&
      Number(packet.warningCount) >= 0,
    "ecosystem-count-schema",
  );
  let errors = 0,
    warnings = 0;
  for (const [index, value] of packet.files.entries()) {
    const row = record(value);
    requireThat(
      row.file === files[index] &&
        typeof row.virtualTs === "string" &&
        row.virtualTs.length > 0 &&
        Array.isArray(row.diagnostics) &&
        row.diagnostics.every((item) => typeof item === "string"),
      "ecosystem-packet-incomplete",
    );
    for (const diagnostic of row.diagnostics) {
      // The owning CLI render_diagnostics prefixes every complete string once;
      // a multiline message can contain other severity-shaped text afterwards.
      const severity =
        /^(error|warning|info|hint):[1-9][0-9]*:[1-9][0-9]*(?: \[TS[0-9]+\])? /u.exec(
          diagnostic as string,
        )?.[1];
      requireThat(severity !== undefined, "ecosystem-diagnostic-severity-schema");
      if (severity === "error") errors += 1;
      if (severity === "warning") warnings += 1;
    }
  }
  requireThat(
    packet.errorCount === errors && packet.warningCount === warnings,
    "ecosystem-diagnostic-count-mismatch",
  );
}
