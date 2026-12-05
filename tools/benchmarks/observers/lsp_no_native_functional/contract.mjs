import assert from 'node:assert/strict';

export function harness(text, expectedFeatures) {
  const rows = text.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const matches = rows.filter((row) => row.reason === 'compiler-artifact' && row.target?.name === 'vize_maestro' && row.profile?.test === true && row.executable);
  assert.equal(matches.length, 1, 'one actual Maestro test-lib artifact required');
  const row = matches[0];
  assert.deepEqual(row.target.kind, ['lib']);
  assert.deepEqual([...row.features].sort(), [...expectedFeatures].sort(), 'actual Cargo features');
  assert.equal(row.fresh, false, 'fresh test harness compile required');
  return row.executable;
}

export function rustcFeatures(stderr, expectedFeatures) {
  const rows = stderr.split('\n').filter((line) => line.includes('--crate-name vize_maestro ') && /\s--test(?:\s|$)/u.test(line));
  assert.equal(rows.length, 1, 'one actual fresh Maestro test rustc invocation');
  const features = [...new Set([...rows[0].matchAll(/feature\s*=\s*\\?["']([A-Za-z0-9_-]+)/gu)].map((match) => match[1]))].sort();
  assert.deepEqual(features, [...expectedFeatures].sort(), 'actual rustc feature cfg, including inherited flags');
  return rows[0];
}

export function catalog(text, binding) {
  const names = []; const totals = []; let terminal = 0; let listing = false;
  for (const line of text.split(/\r?\n/u)) {
    if (line === '') continue;
    if (line.startsWith('{')) {
      assert(!listing, 'Cargo metadata must precede the library catalog');
      const row = JSON.parse(line);
      assert(row && !Array.isArray(row) && ['compiler-artifact', 'build-script-executed', 'build-finished'].includes(row.reason), 'known Cargo catalog envelope');
      if (row.reason === 'compiler-artifact') assert(typeof row.package_id === 'string' && row.target && Array.isArray(row.target.kind), 'Cargo artifact envelope');
      if (row.reason === 'build-script-executed') assert(typeof row.package_id === 'string' && typeof row.out_dir === 'string', 'Cargo build-script envelope');
      if (row.reason === 'build-finished') { assert.equal(row.success, true); terminal++; }
      continue;
    }
    listing = true;
    const name = /^([^\r\n]+): test$/u.exec(line);
    if (name) { assert.equal(totals.length, 0, 'test name after catalog footer'); names.push(name[1]); continue; }
    const total = /^(\d+) tests?, (\d+) benchmarks?$/u.exec(line);
    assert(total, 'unknown library catalog line'); totals.push(total);
  }
  assert.equal(terminal, 1, 'one successful Cargo catalog envelope');
  assert(names.length > 0, 'nonempty compiled test catalog');
  assert.equal(new Set(names).size, names.length, 'unique test names');
  assert(totals.length <= 1, 'at most one optional library catalog footer');
  if (totals.length) { assert.equal(Number(totals[0][1]), names.length); assert.equal(Number(totals[0][2]), 0); }
  for (const name of binding.required_test_suffixes) assert(names.includes(name), `required original/all-feature case ${name}`);
  for (const suffix of binding.native_only_test_suffixes) assert(!names.some((name) => name.endsWith(`::${suffix}`)), `native-only case compiled: ${suffix}`);
  return names;
}

export function suite(text, names) {
  const starts = [...text.matchAll(/^running (\d+) tests?$/gmu)];
  const summaries = [...text.matchAll(/^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;/gmu)];
  assert.equal(starts.length, 1, 'one full library execution');
  assert.equal(summaries.length, 1, 'one complete library result');
  assert.equal(Number(starts[0][1]), names.length);
  const row = summaries[0];
  assert.equal(row[1], 'ok');
  assert.equal(Number(row[2]), names.length);
  for (const value of row.slice(3, 7)) assert.equal(Number(value), 0, 'no failed/ignored/measured/filtered cases');
  return { tests: names.length, passed: Number(row[2]), failed: 0, ignored: 0, measured: 0, filtered: 0 };
}

export function sameImage(before, after) {
  for (const key of ['path', 'bytes', 'sha256', 'dev', 'ino', 'mode', 'mtimeNs', 'ctimeNs']) assert.equal(after[key], before[key], `image custody ${key}`);
}
