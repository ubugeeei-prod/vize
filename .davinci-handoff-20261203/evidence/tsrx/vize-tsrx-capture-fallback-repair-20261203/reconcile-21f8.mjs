import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { verifyObserverPlan } from '/tmp/vize-davinci-tsrx-cli-driver-20261203/tools/benchmarks/scripts/tsrx-observation/plan.ts';
const current = '21f8eb177f5b6c68bb21147a98c02b2da5be9b32', old = 'bb53d7d632132fc75cd7abf7e767d30ebaa9239f';
const root = '/tmp/vize-tsrx-capture-fallback-repair-20261203';
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const git = (...a) => execFileSync('git', a, { maxBuffer: 64 * 1024 * 1024 });
const blob = (ref, path) => git('show', `${ref}:${path}`);
const planPath = 'tools/benchmarks/tsrx-owned-observer-plan.json';
const planBytes = blob(current, planPath), plan = JSON.parse(planBytes), prior = JSON.parse(blob(old, planPath));
assert.equal(git('rev-parse', 'HEAD').toString().trim(), current);
assert.equal(git('status', '--porcelain').length, 0);
assert.equal(hash(planBytes), '8622b90a4719e8e0952aa977e1b9a4dbb204047ddef0f9674a7921ff29dbbe66');
const binding = verifyObserverPlan(process.cwd());
const reviewed = JSON.parse(fs.readFileSync(root + '/kernel-delta-readonly-review.json'));
for (const row of reviewed.files) assert.equal(hash(blob(current, row.path)), row.sha256);
const added = ['tests/tooling/tsrx-capture-fallback.test.ts', 'tests/tooling/tsrx-owned-deadline.test.ts'];
assert.equal(Object.keys(plan.recipeFiles).length, 72);
assert.deepEqual(Object.keys(plan.recipeFiles).sort(), [...Object.keys(prior.recipeFiles), ...added].sort());
const changedPins = Object.keys(prior.recipeFiles).filter(path => prior.recipeFiles[path] !== plan.recipeFiles[path]).sort();
assert.deepEqual(changedPins, ['tools/benchmarks/scripts/tsrx-controller-preflight.ts', 'tools/benchmarks/scripts/tsrx-observation/owned-process-group.ts', 'tools/benchmarks/scripts/tsrx-observation/retained-process-capture.ts']);
for (const [path, expected] of Object.entries(plan.recipeFiles)) assert.equal(hash(blob(current, path)), expected, path);
assert.deepEqual(plan.immutableSharedFiles, prior.immutableSharedFiles);
assert.equal(plan.immutableSharedFiles.length, 9);
for (const row of plan.immutableSharedFiles) assert.equal(hash(blob(current, row.path)), row.sha256);
assert.deepEqual(plan.unchanged, prior.unchanged);
assert.equal(plan.unchanged.source.locks.length, 50);
for (const row of plan.unchanged.source.locks) assert.equal(hash(blob(current, row.path)), row.sha256);
const cpath = 'tools/benchmarks/scripts/tsrx-controller-preflight.ts';
const controller = blob(current, cpath).toString(), oldController = blob(old, cpath).toString();
const entries = s => [...s.matchAll(/"([^"\n]+\.test\.ts)"/gu)].map(m => m[1]);
const newEntries = entries(controller), oldEntries = entries(oldController);
assert.deepEqual(newEntries.filter(p => !added.includes(p)), oldEntries);
assert.deepEqual(newEntries.filter(p => added.includes(p)), [added[1], added[0]]);
for (const path of oldEntries) assert.deepEqual(blob(current, path), blob(old, path));
assert.equal(controller.replace('  "tests/tooling/tsrx-owned-deadline.test.ts",\n', '').replace('  "tests/tooling/tsrx-capture-fallback.test.ts",\n', '').replaceAll('tests 111', 'tests 105').replaceAll('pass 111', 'pass 105'), oldController);
const controls = plan.prospective.controllerControls;
assert.equal(controls.expectedTests, 111); assert.equal(controls.expectedPass, 111);
for (const field of ['fail', 'skip', 'cancel']) assert.equal(controls[field], 0);
assert.equal(controls.monotonicDeadlineControls, 3); assert.equal(controls.stalePidFallbackControls, 3);
const changes = git('diff', '--name-only', old, current).toString().trim().split('\n').sort();
assert.deepEqual(changes, [...added, cpath, 'tools/benchmarks/scripts/tsrx-observation/owned-process-group.ts', 'tools/benchmarks/scripts/tsrx-observation/retained-process-capture.ts', planPath].sort());
assert.equal(hash(blob(current, 'tools/benchmarks/tsrx-safe-qualification-plan.json')), '31cc4c70d0a85305400a362bf8baec5dcccd761ece165c8a000ab2305a45f29a');
const p = plan.unchanged.source;
assert.equal(git('rev-parse', `${p.head}^{tree}`).toString().trim(), p.headTree);
assert.equal(hash(git('diff', '--binary', '--full-index', p.base, p.head)), p.productDiffSha256);
for (const path of p.productPaths) assert.deepEqual(git('ls-tree', current, '--', path), git('ls-tree', old, '--', path));
const finalTap = fs.readFileSync('/tmp/vize-tsrx-monotonic-deadline-child-20261203/final-local108.stdout.tap', 'utf8');
for (const line of ['# tests 108', '# pass 108', '# fail 0', '# cancelled 0', '# skipped 0']) assert(finalTap.split('\n').includes(line));
const report = {
  schema: 1, scope: 'Read-only reconciliation of independent non-authored kernel/deadline review to committed21f8 and controller/recipe closure. Authored capture checked for immutable pin consistency only; no independent self-clearance.',
  source: { head: current, tree: git('rev-parse', `${current}^{tree}`).toString().trim(), parent: git('rev-parse', `${current}^`).toString().trim(), base: old, changedPaths: changes, diffSha256: hash(git('diff', '--binary', old, current)) },
  independentKernelReview: { priorReceipt: root + '/kernel-delta-readonly-review.json', priorReceiptSha256: hash(fs.readFileSync(root + '/kernel-delta-readonly-review.json')), committedBytesExactlyMatchReviewedBytes: true, files: reviewed.files, noNewKernelBlocker: true },
  closure: { plan: binding, recipeCount: 72, recipeInverse: 'exact prior70 plus two additive control files', changedPriorPins: changedPins, all72CommittedAndPhysicalHashesMatch: true, original105ControlFilesByteIdentical: true, originalEntryOrderPreserved: true, controllerExactDelta: 'two new test entries, tests/pass105 to111 only; status and zero fail/cancel/skip gates untouched', additiveCount: 6, deadlineControls: 3, fallbackControls: 3, sharedCount: 9, sharedImmutable: true, lockCount: 50, locksImmutable: true, allOriginalProductAndWorkloadGatesExact: true, historical31ccUnchanged: true, productSource: p.head, productTree: p.headTree, productDiffSha256: p.productDiffSha256, sourceClockAndFixedCapsUnchanged: true },
  ownerEvidenceReadOnly: { localFinal108SummaryMatches: true, ownerReceipt: '/tmp/vize-tsrx-monotonic-deadline-child-20261203/receipt.json', ownerReceiptSha256: hash(fs.readFileSync('/tmp/vize-tsrx-monotonic-deadline-child-20261203/receipt.json')) },
  controlsExecutedByReviewer: 0,
  reviewToolNote: 'Initial metadata read exceeded default1MiB execFileSync buffer on pnpm-lock; retried64MiB. Supplemental product path comparison then encountered intentionally deleted paths; switched to ls-tree identity including absence. No source/control run or change.',
  qualification: 'Finite source delta clear only. Capture337 self-clearance excluded. No suites/Rust/native/build/Actions/performance/whole-protocol admission or dispatch GO.'
};
const path = root + '/committed-21f8-readonly-reconciliation.json';
fs.writeFileSync(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ receipt: path, sha256: hash(fs.readFileSync(path)), head: current, tree: report.source.tree, recipeCount: 72, originalControlFiles: oldEntries.length, sharedCount: 9, lockCount: 50, noNewKernelBlocker: true }));
