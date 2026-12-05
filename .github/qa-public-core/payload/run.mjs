import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authenticate, recheck } from './auth.mjs';
import { command, read, save, sha } from './io.mjs';
import * as check from './checks.mjs';

const [consumer, version, outputArgument, ...extra] = process.argv.slice(2);
assert(consumer && version && outputArgument && extra.length === 0, 'Usage: run.mjs FRESH_AUTHENTICATED_CONSUMER_ROOT EXACT_VERSION NEW_OUTPUT_DIR');
const removedAmbientNames = Object.keys(process.env).filter(name => /^(GH_TOKEN|GITHUB_TOKEN|NODE_AUTH_TOKEN|NPM_TOKEN|NPM_CONFIG_.*AUTH.*|CORSA_.*|TSGO_.*|TSRS_.*|VIZE_.*)$/i.test(name));
for (const name of removedAmbientNames) delete process.env[name];
const scripts = path.dirname(fileURLToPath(import.meta.url)), output = path.resolve(outputArgument);
assert(output !== scripts && !scripts.startsWith(output + path.sep));
assert(!fs.existsSync(output) || (fs.lstatSync(output).isDirectory() && fs.readdirSync(output).length === 0), 'New or empty output directory required');
fs.mkdirSync(output, { recursive: true });
const ids = ['linter-review-14435', 'linter-props-14448', 'linter-arrow-14462', 'linter-cjs-14463', 'compiler-singleton-model', 'formatter-css-14457', 'mapper-required-14436', 'mapper-name-14441'];
const summary = { schema: 'vize.public-core-fixed.result.v1', state: 'initialized', startedAt: new Date().toISOString(), version,
  sourceFullQualification: null, officialCutAuthorization: null, publicBehaviorAccepted: false,
  removedAmbientCredentialOrProviderNames: removedAmbientNames,
  boundary: 'Only these eight public core cohorts. No Go77dd/04, default7.0.2 LSP, call69/completion/protocol7, Nuxt/Pkl or whole-product coverage claim.' };
save(path.join(output, 'summary.json'), summary);
const rows = [];
let authentication, manifest;
try {
  const manifestBytes = fs.readFileSync(path.join(scripts, 'manifest.json')); manifest = JSON.parse(manifestBytes);
  assert.equal(manifest.schema, 'vize.public-core-fixed.payload.v1');
  for (const file of manifest.files) {
    const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256);
  }
  const pins = read(path.join(scripts, 'source-pins.json'));
  for (const file of pins.files) {
    const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256);
  }
  summary.payloadManifestSha256 = sha(manifestBytes); summary.sourcePinsSha256 = sha(fs.readFileSync(path.join(scripts, 'source-pins.json')));
  authentication = authenticate(consumer, version, output, pins);
  summary.candidate = authentication.candidate; summary.source = authentication.source;
  summary.standardPublicBeta = authentication.standardPublicBeta;
  const root = authentication.root, fixtures = path.join(scripts, 'fixtures');
  const projects = fs.mkdtempSync(path.join(root, '.vize-core-fixed-'));
  assert(!projects.startsWith(output + path.sep) && !output.startsWith(projects + path.sep), 'Output and runtime projects must not contain one another');
  summary.projectsRoot = projects;
  const cli = path.join(root, 'node_modules/.bin/vize');
  const definitions = [
    [ids[0], 'capture-runners/review.mjs', ['--cli', cli, '--fixture-root', path.join(fixtures, 'linter-review'), '--out'], 90000],
    [ids[1], 'capture-runners/props.mjs', ['--cli', cli, '--fixture-root', path.join(fixtures, 'linter-props'), '--shadow-root', path.join(fixtures, 'shadowed-object-assign'), '--out'], 180000],
    [ids[2], 'capture-runners/arrow.mjs', ['--cli', cli, '--fixture-root', path.join(fixtures, 'linter-arrow'), '--out'], 180000],
    [ids[3], 'capture-runners/cjs.mjs', ['--cli', cli, '--fixture-root', path.join(fixtures, 'linter-cjs'), '--out'], 900000],
    [ids[4], 'compiler-observe.mjs', [root], 960000],
    [ids[5], 'css-observe.mjs', [root], 300000],
    [ids[6], 'mapper-observe.mjs', [root], 180000],
    [ids[7], 'mapper-name-observe.mjs', [root], 180000],
  ];
  for (const [id, script, args, timeout] of definitions) {
    const directory = path.join(output, id), project = path.join(projects, id);
    fs.mkdirSync(directory); fs.mkdirSync(project);
    const row = { id, version, candidate: authentication.candidate, source: authentication.source,
      authReceiptSha256: authentication.authReceipt.sha256, project, accepted: false, observations: 0 };
    try {
      const argv = [path.join(scripts, script), ...args, project, ...(id === ids[4] ? [version] : [])];
      row.process = command(directory, 'collector', process.execPath, argv, { cwd: root, env: { QA_CAPTURE_DIR: project }, timeout });
      check.processHealthy(row.process, 0);
      if (id.startsWith('linter-')) Object.assign(row, check.linter(project, id, fixtures));
      else if (id === ids[4]) Object.assign(row, check.compiler(project, authentication.loadedImages[0].sha256, fixtures));
      else if (id === ids[5]) Object.assign(row, check.css(project, pins));
      else if (id === ids[6]) Object.assign(row, check.requiredMapper(project, fixtures));
      else Object.assign(row, check.nameMapper(project, pins, fixtures));
      row.accepted = true;
    } catch (error) { row.error = { message: error.message, stack: error.stack }; }
    finally {
      try { fs.cpSync(project, path.join(directory, 'observations'), { recursive: true }); }
      catch (error) { row.accepted = false; row.evidenceCopyError = { message: error.message, stack: error.stack }; }
      rows.push(row); save(path.join(directory, 'cohort-receipt.json'), row); save(path.join(output, 'cohorts.json'), rows);
    }
  }
  assert.deepEqual(rows.map(row => row.id), ids);
  assert(rows.every(row => row.accepted), 'A strict public core cohort failed; no arbitrary nonzero or missing observation is accepted');
  assert.equal(rows.reduce((count, row) => count + row.observations, 0), 74);
  summary.state = 'all-eight-core-cohorts-passed'; summary.publicBehaviorAccepted = true;
} catch (error) {
  summary.state = 'failed'; summary.error = { message: error.message, stack: error.stack }; process.exitCode = 1;
} finally {
  for (const id of ids) if (!rows.some(row => row.id === id)) {
    const row = { id, accepted: false, observations: 0, blockedBeforeExecution: true, reason: 'Common authenticated provider/payload gate did not complete', version,
      sourceFullQualification: null, officialCutAuthorization: null };
    rows.push(row); save(path.join(output, id, 'cohort-receipt.json'), row);
  }
  try {
    if (authentication) recheck(authentication);
    if (manifest) for (const file of manifest.files) {
      const bytes = fs.readFileSync(path.join(scripts, file.path)); assert.equal(bytes.length, file.bytes); assert.equal(sha(bytes), file.sha256);
    }
    summary.payloadInputsUnchanged = manifest ? true : null;
    summary.authenticatedInstalledIdentitiesUnchanged = authentication ? true : null;
  } catch (error) {
    summary.state = 'failed'; summary.publicBehaviorAccepted = false; summary.postIdentityError = error.stack; process.exitCode = 1;
    for (const row of rows) {
      row.behaviorMatchedBeforePostIdentity = row.accepted; row.accepted = false; row.postIdentityRejected = true;
      save(path.join(output, row.id, 'cohort-receipt.json'), row);
    }
  }
  summary.completedAt = new Date().toISOString(); summary.cohortResults = rows.map(row => ({ id: row.id, accepted: row.accepted, observations: row.observations, error: row.error ?? null }));
  save(path.join(output, 'cohorts.json'), rows); save(path.join(output, 'summary.json'), summary);
  console.log(JSON.stringify(summary));
}
