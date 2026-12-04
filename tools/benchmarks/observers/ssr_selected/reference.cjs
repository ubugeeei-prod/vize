const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const util = require('node:util');
const [base, casesPath, out] = process.argv.slice(2);
assert(base && casesPath && out, 'usage: reference.cjs PNPM_DIRECTORY CASES_JSON OUTPUT_DIRECTORY');
const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
fs.mkdirSync(out, {recursive: true});
function encode(root) {
  const seen = new Map(); let next = 1;
  function value(v) {
    if (v === undefined) return {$type: 'undefined'};
    if (typeof v === 'bigint') return {$type: 'bigint', value: String(v)};
    if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0))) return {$type: 'number', value: Object.is(v, -0) ? '-0' : String(v)};
    if (v === null || !['object', 'symbol', 'function'].includes(typeof v)) return v;
    if (seen.has(v)) return {$ref: seen.get(v)};
    const id = next++; seen.set(v, id);
    if (typeof v === 'symbol') return {$id: id, $type: 'symbol', key: Symbol.keyFor(v) ?? null, description: v.description ?? null};
    assert.notEqual(typeof v, 'function', 'unexpected function in returned public compiler Result');
    const record = {$id: id, $type: v instanceof Set ? 'set' : v instanceof Map ? 'map' : Array.isArray(v) ? 'array' : 'object', constructor: Object.getPrototypeOf(v)?.constructor?.name ?? null};
    if (v instanceof Set) record.values = [...v].map(value);
    if (v instanceof Map) record.entries = [...v].map(([k, v]) => [value(k), value(v)]);
    record.properties = Reflect.ownKeys(v).map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(v, key);
      assert(Object.hasOwn(descriptor, 'value'), 'unexpected accessor in public compiler Result');
      return {key: value(key), enumerable: descriptor.enumerable, configurable: descriptor.configurable, writable: descriptor.writable, value: value(descriptor.value)};
    });
    return record;
  }
  return value(root);
}
for (const version of ['3.5.35', '3.6.0-rc.17']) {
  const directory = path.join(base, `@vue+compiler-ssr@${version}/node_modules/@vue/compiler-ssr`);
  const compiler = require(directory); const declared = require(path.join(directory, 'package.json')).version;
  assert.equal(declared, version);
  const rows = [];
  for (const c of cases) {
    const options = {mode: 'function'};
    const observe = () => { const errors = []; const result = compiler.compile(c.source, {...options, onError: error => errors.push({code:error.code, message:error.message, loc:error.loc})}); return {errors, result}; };
    const first = observe(), repeat = observe();
    const raw = util.inspect(first, {depth:null, maxArrayLength:null, maxStringLength:null, colors:false, compact:false});
    fs.writeFileSync(path.join(out, `vue-${version}-${c.id}.raw.txt`), raw + '\n');
    const packet = encode(first), repeated = encode(repeat);
    assert.deepEqual(packet, repeated, `${version}/${c.id}: full repeated public Result`);
    rows.push({id:c.id, source:c.source, options, publicFields:Reflect.ownKeys(first.result), completePacket:packet, code:first.result.code, preamble:first.result.preamble, map:encode(first.result.map), errors:first.errors});
  }
  const file = path.join(out, `vue-${version}-complete-packets.json`);
  fs.writeFileSync(file, JSON.stringify({version, implementationSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(directory,'dist/compiler-ssr.cjs.js'))).digest('hex'),rows}, null, 2) + '\n');
  console.log(JSON.stringify({version,cases:rows.length,file,bytes:fs.statSync(file).size,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
}
