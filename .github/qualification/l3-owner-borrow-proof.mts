// Temporary hosted qualification probe. It compiles the actual documented
// controls against metadata built from one exact, clean repaired source.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function recordValue(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value))
    throw new Error(`${label}: expected an object`);
  return value;
}
function arrayValue(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label}: expected an array`);
  return value;
}
function stringValue(value: unknown, label: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0))
    throw new Error(`${label}: expected ${allowEmpty ? "a" : "a nonempty"} string`);
  return value;
}
function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label}: expected a boolean`);
  return value;
}
function integerValue(value: unknown, label: string, minimum = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum)
    throw new Error(`${label}: expected a safe integer >= ${minimum}`);
  return value;
}
function nullableString(value: unknown, label: string): string | null {
  return value === null ? null : stringValue(value, label, true);
}
function stringArray(value: unknown, label: string): string[] {
  return arrayValue(value, label).map((item: unknown, index: number) =>
    stringValue(item, `${label}[${index}]`),
  );
}
function parseJson(text: string, label: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch (error: unknown) {
    throw new Error(`${label}: invalid JSON`, { cause: error });
  }
}
interface SpanText {
  text: string;
  highlight_start: number;
  highlight_end: number;
}
interface RustSpan {
  file_name: string;
  byte_start: number;
  byte_end: number;
  line_start: number;
  line_end: number;
  column_start: number;
  column_end: number;
  is_primary: boolean;
  text: SpanText[];
  label: string | null;
  suggested_replacement: string | null;
  suggestion_applicability: string | null;
  expansion: RustExpansion | null;
}
interface RustExpansion {
  span: RustSpan;
  macro_decl_name: string;
  def_site_span: RustSpan | null;
}
interface RustCode {
  code: string;
  explanation: string | null;
}
interface RustDiagnostic {
  level: string;
  message: string;
  code: RustCode | null;
  spans: RustSpan[];
  children: RustDiagnostic[];
  rendered: string | null;
}
function parseSpan(value: unknown, label: string, depth = 0): RustSpan {
  if (depth > 64) throw new Error(`${label}: excessive expansion depth`);
  const span = recordValue(value, label);
  const byte_start = integerValue(span.byte_start, `${label}.byte_start`);
  const byte_end = integerValue(span.byte_end, `${label}.byte_end`);
  const line_start = integerValue(span.line_start, `${label}.line_start`, 1);
  const line_end = integerValue(span.line_end, `${label}.line_end`, 1);
  const column_start = integerValue(span.column_start, `${label}.column_start`, 1);
  const column_end = integerValue(span.column_end, `${label}.column_end`, 1);
  if (byte_end < byte_start || line_end < line_start ||
      (line_end === line_start && column_end < column_start))
    throw new Error(`${label}: inverted source range`);
  const text = arrayValue(span.text, `${label}.text`).map((item: unknown, index: number) => {
    const entry = recordValue(item, `${label}.text[${index}]`);
    const start = integerValue(entry.highlight_start, `${label}.text[${index}].highlight_start`, 1);
    const end = integerValue(entry.highlight_end, `${label}.text[${index}].highlight_end`, 1);
    if (end < start) throw new Error(`${label}.text[${index}]: inverted highlight`);
    return { text: stringValue(entry.text, `${label}.text[${index}].text`, true),
      highlight_start: start, highlight_end: end };
  });
  const applicability = nullableString(span.suggestion_applicability, `${label}.suggestion_applicability`);
  if (applicability !== null &&
      !["MachineApplicable", "MaybeIncorrect", "HasPlaceholders", "Unspecified"].includes(applicability))
    throw new Error(`${label}: unknown suggestion applicability`);
  let expansion: RustExpansion | null = null;
  if (span.expansion !== null) {
    const entry = recordValue(span.expansion, `${label}.expansion`);
    expansion = {
      span: parseSpan(entry.span, `${label}.expansion.span`, depth + 1),
      macro_decl_name: stringValue(entry.macro_decl_name, `${label}.expansion.macro_decl_name`),
      def_site_span: entry.def_site_span === null ? null :
        parseSpan(entry.def_site_span, `${label}.expansion.def_site_span`, depth + 1),
    };
  }
  return {
    file_name: stringValue(span.file_name, `${label}.file_name`),
    byte_start, byte_end, line_start, line_end, column_start, column_end,
    is_primary: booleanValue(span.is_primary, `${label}.is_primary`), text,
    label: nullableString(span.label, `${label}.label`),
    suggested_replacement: nullableString(span.suggested_replacement, `${label}.suggested_replacement`),
    suggestion_applicability: applicability, expansion,
  };
}
function parseDiagnostic(value: unknown, label: string, topLevel: boolean, depth = 0): RustDiagnostic {
  if (depth > 64) throw new Error(`${label}: excessive diagnostic depth`);
  const entry = recordValue(value, label);
  if (topLevel && entry.$message_type !== "diagnostic")
    throw new Error(`${label}: unexpected rustc message type`);
  const level = stringValue(entry.level, `${label}.level`);
  if (!["error", "warning", "note", "help", "failure-note"].includes(level))
    throw new Error(`${label}: unknown diagnostic level ${level}`);
  let code: RustCode | null = null;
  if (entry.code !== null) {
    const raw = recordValue(entry.code, `${label}.code`);
    const name = stringValue(raw.code, `${label}.code.code`);
    if (!/^(?:E\d{4}|[a-z][a-z0-9_]*)$/u.test(name))
      throw new Error(`${label}: invalid diagnostic code ${name}`);
    code = { code: name, explanation: nullableString(raw.explanation, `${label}.code.explanation`) };
  }
  return {
    level, message: stringValue(entry.message, `${label}.message`), code,
    spans: arrayValue(entry.spans, `${label}.spans`).map((span: unknown, index: number) =>
      parseSpan(span, `${label}.spans[${index}]`)),
    children: arrayValue(entry.children, `${label}.children`).map((child: unknown, index: number) =>
      parseDiagnostic(child, `${label}.children[${index}]`, false, depth + 1)),
    rendered: nullableString(entry.rendered, `${label}.rendered`),
  };
}
interface CargoArtifact {
  reason: "compiler-artifact";
  target: { name: string; kind: string[]; crate_types: string[]; src_path: string };
  package_id: string;
  manifest_path: string;
  filenames: string[];
}
function parseArtifact(value: unknown, label: string): CargoArtifact {
  const entry = recordValue(value, label);
  if (entry.reason !== "compiler-artifact") throw new Error(`${label}: wrong artifact reason`);
  const target = recordValue(entry.target, `${label}.target`);
  const kind = stringArray(target.kind, `${label}.target.kind`);
  const crate_types = stringArray(target.crate_types, `${label}.target.crate_types`);
  const allowedKinds = new Set(["lib", "rlib", "dylib", "cdylib", "staticlib", "proc-macro",
    "bin", "example", "test", "bench", "custom-build"]);
  if (kind.length === 0 || kind.some((item) => !allowedKinds.has(item)) ||
      new Set(kind).size !== kind.length || crate_types.length === 0 ||
      crate_types.some((item) => !["lib", "rlib", "dylib", "cdylib", "staticlib", "proc-macro", "bin"].includes(item)))
    throw new Error(`${label}: unknown or empty Cargo target kind/crate type`);
  const name = stringValue(target.name, `${label}.target.name`);
  if (!/^[A-Za-z0-9_-]+$/u.test(name)) throw new Error(`${label}: invalid target name`);
  const filenames = stringArray(entry.filenames, `${label}.filenames`);
  if (filenames.length === 0 || new Set(filenames).size !== filenames.length)
    throw new Error(`${label}: missing or duplicate physical artifact filenames`);
  for (const filename of filenames) {
    if (!isAbsolute(filename) || !existsSync(filename) || !statSync(filename).isFile() || statSync(filename).size === 0)
      throw new Error(`${label}: artifact is not a nonempty physical file: ${filename}`);
  }
  recordValue(entry.profile, `${label}.profile`);
  stringArray(entry.features, `${label}.features`);
  booleanValue(entry.fresh, `${label}.fresh`);
  if (entry.executable !== null) stringValue(entry.executable, `${label}.executable`);
  return { reason: "compiler-artifact", package_id: stringValue(entry.package_id, `${label}.package_id`),
    manifest_path: stringValue(entry.manifest_path, `${label}.manifest_path`),
    target: { name, kind, crate_types, src_path: stringValue(target.src_path, `${label}.target.src_path`) },
    filenames };
}
function validateBuildScript(entry: Record<string, unknown>, label: string): void {
  stringValue(entry.package_id, `${label}.package_id`);
  stringArray(entry.linked_libs, `${label}.linked_libs`);
  stringArray(entry.linked_paths, `${label}.linked_paths`);
  stringArray(entry.cfgs, `${label}.cfgs`);
  stringValue(entry.out_dir, `${label}.out_dir`);
  for (const [index, raw] of arrayValue(entry.env, `${label}.env`).entries()) {
    const pair = arrayValue(raw, `${label}.env[${index}]`);
    if (pair.length !== 2) throw new Error(`${label}.env[${index}]: expected a key/value pair`);
    stringValue(pair[0], `${label}.env[${index}][0]`);
    stringValue(pair[1], `${label}.env[${index}][1]`, true);
  }
}
function allErrors(diagnostics: RustDiagnostic[]): RustDiagnostic[] {
  const errors: RustDiagnostic[] = [];
  const pending = [...diagnostics];
  while (pending.length > 0) {
    const diagnostic = pending.pop();
    if (!diagnostic) throw new Error("diagnostic traversal lost an entry");
    if (diagnostic.level === "error") errors.push(diagnostic);
    pending.push(...diagnostic.children);
  }
  return errors;
}
function physicalMetadata(filename: string): boolean {
  return existsSync(filename) && statSync(filename).isFile() && statSync(filename).size > 0;
}
function positionAt(source: string, offset: number): { line: number; column: number } {
  const bytes = Buffer.from(source);
  if (offset > bytes.length) throw new Error("diagnostic byte offset exceeds the physical fixture");
  const prefixBytes = bytes.subarray(0, offset);
  const prefix = prefixBytes.toString("utf8");
  if (!Buffer.from(prefix).equals(prefixBytes)) throw new Error("diagnostic splits a UTF-8 scalar");
  const lines = prefix.split("\n");
  const last = lines.at(-1);
  if (last === undefined) throw new Error("source position has no line");
  return { line: lines.length, column: [...last].length + 1 };
}
const primaryStatements = new Map<string, { statement: string; token: string }>([
  ["drop_owner:E0505", { statement: "drop(owner);", token: "owner" }],
  ["replace_owner:E0506", { statement: "owner = replacement;", token: "owner" }],
  ["reuse_slot:E0502", { statement: "drop(slot.take());", token: "slot" }],
  ["reuse_slot:E0506", { statement: "*slot = Some(replacement);", token: "*slot" }],
]);
function verifyPrimary(diagnostic: RustDiagnostic, id: string, fixture: string, source: string): unknown {
  const code = diagnostic.code?.code;
  const specification = code ? primaryStatements.get(`${id}:${code}`) : undefined;
  if (!code || !specification) throw new Error(`${id}: unknown primary-span cause`);
  const sourceLines = source.split("\n");
  const matches = sourceLines.flatMap((line, index) =>
    line.trim() === specification.statement ? [{ line, number: index + 1 }] : []);
  if (matches.length !== 1) throw new Error(`${id}:${code}: missing actual offending fixture statement`);
  const expected = matches[0];
  if (!expected) throw new Error(`${id}:${code}: expected primary statement disappeared`);
  const prefix = sourceLines.slice(0, expected.number - 1).join("\n") + (expected.number > 1 ? "\n" : "");
  const lineStart = Buffer.byteLength(prefix);
  const lineEnd = lineStart + Buffer.byteLength(expected.line);
  const tokenColumn = expected.line.indexOf(specification.token);
  if (tokenColumn < 0) throw new Error(`${id}:${code}: missing offending token`);
  const tokenStart = lineStart + Buffer.byteLength(expected.line.slice(0, tokenColumn));
  const tokenEnd = tokenStart + Buffer.byteLength(specification.token);
  const primaries = diagnostic.spans.filter((span) => span.is_primary);
  if (primaries.length === 0) throw new Error(`${id}:${code}: no actual primary span`);
  const checkedSpans = primaries.map((span) => {
    if (!existsSync(span.file_name) || realpathSync(span.file_name) !== realpathSync(fixture))
      throw new Error(`${id}:${code}: primary span does not identify the physical fixture`);
    const start = positionAt(source, span.byte_start);
    const end = positionAt(source, span.byte_end);
    const text = span.text[0];
    if (span.byte_end <= span.byte_start || span.byte_start < lineStart || span.byte_end > lineEnd ||
        span.byte_start >= tokenEnd || span.byte_end <= tokenStart ||
        span.line_start !== expected.number || span.line_end !== expected.number ||
        span.line_start !== start.line || span.line_end !== end.line ||
        span.column_start !== start.column || span.column_end !== end.column ||
        span.text.length !== 1 || !text || text.text !== expected.line ||
        text.highlight_start !== span.column_start || text.highlight_end !== span.column_end)
      throw new Error(`${id}:${code}: primary source range/text differs from its actual fixture operation`);
    return { ...span, fixture_slice: Buffer.from(source).subarray(span.byte_start, span.byte_end).toString("utf8") };
  });
  return { code, expected_statement: specification.statement, actual_primary_spans: checkedSpans };
}

const [rootArg, outputArg, sourceSha, ...extra] = process.argv.slice(2);
if (!rootArg || !outputArg || !sourceSha || extra.length || !/^[a-f0-9]{40}$/u.test(sourceSha))
  throw new Error("usage: probe <source-root> <new-evidence-directory> <full-source-sha>");
const root = realpathSync(resolve(rootArg));
const output = resolve(outputArg);
if (
  output === root ||
  (output.startsWith(root + "/") && !output.startsWith(join(root, "target") + "/"))
)
  throw new Error("evidence must stay outside tracked source");
const digest = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const command = (program: string, args: string[], timeout = 60_000) =>
  spawnSync(program, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    timeout,
  });
const checked = (program: string, args: string[]) => {
  const result = command(program, args);
  if (result.error || result.signal !== null || result.status !== 0)
    throw result.error ?? new Error(`${program} ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
};
if (checked("git", ["rev-parse", "HEAD"]).trim() !== sourceSha)
  throw new Error("physical source differs from requested source");
checked("git", ["diff", "--quiet"]);
checked("git", ["diff", "--cached", "--quiet"]);
const lock = readFileSync(join(root, "Cargo.lock"), "utf8");
const pinVersions = [...lock.matchAll(/^name = "pin-project-lite"\nversion = "([^"]+)"/gmu)].map(
  (match) => match[1],
);
if (pinVersions.length !== 1 || pinVersions[0] !== "0.2.19")
  throw new Error("this proof requires the integrated pin-project-lite 0.2.19 repair");

const file = "davinci/vize_l4/src/targets/dom/artifact/prepared.rs";
const source = readFileSync(join(root, file), "utf8");
const blocks: { tag: string; source: string; line: number }[] = [];
const lines = source.split("\n");
for (let index = 0; index < lines.length; index++) {
  const physicalLine = lines[index];
  if (physicalLine === undefined) throw new Error("documentation line disappeared");
  const opening = /^\s*\/\/\/ ```(.*)$/u.exec(physicalLine);
  if (!opening) continue;
  const start = index + 2;
  const code: string[] = [];
  for (index++; index < lines.length; index++) {
    const currentLine = lines[index];
    if (currentLine === undefined) throw new Error("documentation code line disappeared");
    const line = /^\s*\/\/\/(?: ?)(.*)$/u.exec(currentLine);
    if (!line) throw new Error(`unterminated documentation block at ${start}`);
    if (line[1] === "```") break;
    code.push(stringValue(line[1], `documentation code at ${index + 1}`, true));
  }
  blocks.push({ tag: stringValue(opening[1], `documentation tag at ${start}`, true), source: code.join("\n") + "\n", line: start });
}
const specifications = [
  { id: "positive", tag: "", name: "fn replace_after_release", codes: [] },
  { id: "drop_owner", tag: "compile_fail,E0505", name: "fn drop_owner", codes: ["E0505"] },
  { id: "replace_owner", tag: "compile_fail,E0506", name: "fn replace_owner", codes: ["E0506"] },
  { id: "reuse_slot", tag: "compile_fail,E0502", name: "fn reuse_slot", codes: ["E0502", "E0506"] },
];
const selected = specifications.map((specification) => {
  const matches = blocks.filter(
    (block) => block.tag === specification.tag && block.source.includes(specification.name),
  );
  const match = matches[0];
  if (matches.length !== 1 || !match)
    throw new Error(`missing or ambiguous actual control ${specification.id}`);
  return { ...specification, ...match };
});
mkdirSync(dirname(output), { recursive: true });
mkdirSync(output);
writeFileSync(join(output, "probe-source.mts"), readFileSync(import.meta.filename));
writeFileSync(join(output, "prepared-source.rs"), source);
writeFileSync(join(output, "source-sha.txt"), sourceSha + "\n");
const cargo = process.env.CARGO ?? "cargo";
const rustc = process.env.RUSTC ?? "rustc";
const rustcIdentity = checked(rustc, ["--version", "--verbose"]);
const channel = /^channel = "([^"]+)"/mu.exec(
  readFileSync(join(root, "rust-toolchain.toml"), "utf8"),
)?.[1];
if (!channel || !rustcIdentity.startsWith(`rustc ${channel} `))
  throw new Error("actual rustc does not match the checkout toolchain");
writeFileSync(join(output, "rustc-identity.txt"), rustcIdentity);
const buildArgs = [
  "check",
  "--locked",
  "--profile",
  "ci",
  "-p",
  "vize_l4",
  "--message-format=json",
];
const build = command(cargo, buildArgs, 600_000);
writeFileSync(join(output, "build.jsonl"), build.stdout ?? "");
writeFileSync(join(output, "build.stderr"), build.stderr ?? "");
writeFileSync(join(output, "build-invocation.json"), JSON.stringify({
  command: [cargo, ...buildArgs], exit_code: build.status, signal: build.signal,
  process_error: build.error?.message ?? null,
}, null, 2) + "\n");
if (build.error || build.signal !== null || build.status !== 0)
  throw build.error ?? new Error(`exact source metadata build failed: ${build.status}/${build.signal}`);

const metadata = new Map<string, string>();
const dependencyDirectories = new Set<string>();
const nativeSources = new Map([
  ["vize_l3", "davinci/vize_l3"],
  ["vize_l1_to_l2", "davinci/vize_l1_to_l2"],
]);
let buildFinished = 0;
for (const [index, line] of build.stdout.split("\n").filter(Boolean).entries()) {
  const label = `Cargo message ${index + 1}`;
  const raw = parseJson(line, label);
  const entry = recordValue(raw, label);
  const reason = stringValue(entry.reason, `${label}.reason`);
  if (reason === "build-finished") {
    if (!booleanValue(entry.success, `${label}.success`)) throw new Error("Cargo reported an unsuccessful build");
    buildFinished++;
    continue;
  }
  if (reason === "compiler-message") {
    const diagnostic = parseDiagnostic(entry.message, `${label}.message`, false);
    if (allErrors([diagnostic]).length) throw new Error(`${label}: Cargo emitted an error`);
    continue;
  }
  if (reason === "build-script-executed") {
    validateBuildScript(entry, label);
    continue;
  }
  if (reason !== "compiler-artifact") throw new Error(`${label}: unknown Cargo reason ${reason}`);
  const message = parseArtifact(raw, label);
  for (const filename of message.filenames) dependencyDirectories.add(realpathSync(dirname(filename)));
  const owner = nativeSources.get(message.target.name);
  if (!owner) continue;
  if (message.target.kind.length !== 1 || message.target.kind[0] !== "lib" ||
      message.target.crate_types.length !== 1 || message.target.crate_types[0] !== "lib")
    throw new Error(`wrong native library target for ${message.target.name}`);
  if (realpathSync(message.manifest_path) !== realpathSync(join(root, owner, "Cargo.toml")) ||
      realpathSync(message.target.src_path) !== realpathSync(join(root, owner, "src/lib.rs")))
    throw new Error(`metadata is not from the physical source owner ${message.target.name}`);
  const candidates = message.filenames.filter((filename) => filename.endsWith(".rmeta"));
  const candidate = candidates[0];
  if (candidates.length !== 1 || !candidate || !physicalMetadata(candidate) ||
      !new RegExp(`^lib${message.target.name}-[a-f0-9]+\\.rmeta$`, "u").test(basename(candidate)))
    throw new Error(`missing actual native metadata for ${message.target.name}`);
  const physical = realpathSync(candidate);
  if (metadata.has(message.target.name) && metadata.get(message.target.name) !== physical)
    throw new Error(`ambiguous metadata for ${message.target.name}`);
  metadata.set(message.target.name, physical);
}
if (buildFinished !== 1 || metadata.size !== 2 || dependencyDirectories.size === 0)
  throw new Error("build did not discover one successful build and both genuine native dependencies");
const dependencyArgs = [...dependencyDirectories]
  .sort()
  .flatMap((directory) => ["-L", `dependency=${directory}`]);
const externArgs = [...metadata].sort().flatMap(([name, path]) => ["--extern", `${name}=${path}`]);
const results: unknown[] = [];
for (const control of selected) {
  const directory = join(output, control.id);
  mkdirSync(directory);
  const fixture = join(directory, "control.rs");
  writeFileSync(fixture, control.source);
  const crate = `owner_control_${control.id}`;
  const args = [
    "--crate-name",
    crate,
    "--crate-type",
    "lib",
    "--edition",
    "2024",
    "--emit=metadata",
    "--error-format=json",
    "--out-dir",
    directory,
    ...dependencyArgs,
    ...externArgs,
    fixture,
  ];
  const result = command(rustc, args);
  writeFileSync(join(directory, "stdout.txt"), result.stdout ?? "");
  writeFileSync(join(directory, "stderr.jsonl"), result.stderr ?? "");
  const report = {
    id: control.id,
    documentation_line: control.line,
    fixture_sha256: digest(control.source),
    command: [rustc, ...args],
    exit_code: result.status,
    signal: result.signal,
    process_error: result.error?.message ?? null,
    stderr_sha256: digest(result.stderr ?? ""),
    expected_error_codes: control.codes,
  };
  writeFileSync(join(directory, "invocation.json"), JSON.stringify(report, null, 2));
  if (result.error) throw result.error;
  if (result.signal !== null) throw new Error(`${control.id}: compiler terminated by ${result.signal}`);
  if (readFileSync(fixture, "utf8") !== control.source)
    throw new Error(`${control.id}: physical compiler fixture changed`);
  const diagnostics = result.stderr.split("\n").filter(Boolean).map((line, index) =>
    parseDiagnostic(parseJson(line, `${control.id} stderr ${index + 1}`), `${control.id} diagnostic ${index + 1}`, true));
  const actualErrors = allErrors(diagnostics);
  const summaries = actualErrors.filter((diagnostic) =>
    /^aborting due to \d+ previous errors?(?:; \d+ warnings? emitted)?$/u.test(diagnostic.message));
  const errors = actualErrors.filter((diagnostic) => !summaries.includes(diagnostic));
  const codes = errors.map((diagnostic) => diagnostic.code?.code ?? "UNCODED").sort();
  const expectedCodes = [...control.codes].sort();
  const emittedMetadata = join(directory, `lib${crate}.rmeta`);
  const primaryChecks: unknown[] = [];
  if (control.codes.length === 0) {
    if (result.status !== 0 || actualErrors.length || !physicalMetadata(emittedMetadata))
      throw new Error("matching positive owner control did not produce genuine metadata with exit 0");
  } else {
    if (result.status !== 1 || existsSync(emittedMetadata) ||
        JSON.stringify(codes) !== JSON.stringify(expectedCodes) || summaries.length !== 1)
      throw new Error(`${control.id}: wrong actual rejection cause ${JSON.stringify(codes)}, exit ${result.status}`);
    const summary = summaries[0];
    const count = summary ? /^aborting due to (\d+) previous errors?/u.exec(summary.message)?.[1] : undefined;
    if (!summary || summary.code !== null || summary.spans.length || summary.children.length ||
        count === undefined || Number(count) !== errors.length)
      throw new Error(`${control.id}: compiler abort summary does not match the actual errors`);
    for (const diagnostic of errors)
      primaryChecks.push(verifyPrimary(diagnostic, control.id, fixture, control.source));
  }

  results.push({ ...report, actual_error_codes: codes, errors, primary_checks: primaryChecks,
    emitted_metadata_sha256: control.codes.length === 0 ? digest(readFileSync(emittedMetadata)) : null,
  });
}
writeFileSync(
  join(output, "evidence.json"),
  JSON.stringify(
    {
      schema: "vize.owner-borrow-proof.v1",
      source_sha: sourceSha,
      prepared_source_sha256: digest(source),
      lock_sha256: digest(lock),
      rustc_identity: rustcIdentity,
      metadata: Object.fromEntries(metadata),
      metadata_artifacts: [...metadata].map(([name, path]) => ({
        name, path, sha256: digest(readFileSync(path)), bytes: statSync(path).size,
      })),
      results,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `Verified positive ownership metadata and ${selected.length - 1} actual borrow rejections: ${output}`,
);
