const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const oracle = process.env.VIZE_ENTITY_ORACLE_DIR || __dirname;
const requireOracle = require('node:module').createRequire(oracle + '/package.json');
const dom = requireOracle('@vue/compiler-dom');
const ssr = requireOracle('@vue/compiler-ssr');
const domPackage = requireOracle('@vue/compiler-dom/package.json');
const ssrPackage = requireOracle('@vue/compiler-ssr/package.json');
assert.equal(domPackage.version, '3.5.35');
assert.equal(ssrPackage.version, '3.5.35');
const lock = JSON.parse(fs.readFileSync(oracle + '/package-lock.json', 'utf8'));
const locked = (name) => Object.entries(lock.packages).find(([key]) => key.endsWith('node_modules/' + name))[1];
assert.equal(locked('@vue/compiler-dom').integrity, 'sha512-k+bprkXxuqhVajgTx5mUHuir7TwQzUKOWR40ng1ncAqQRPnrLngGGgqVEEhOnTMlc8btHYVKmrP8s5Qyg0hvYA==');
assert.equal(locked('@vue/compiler-ssr').integrity, 'sha512-rGhAeXgdM7/ffTJGXT69rCCdTmjDewnFuUZfBQQHTdcEBeWdT5HCGY60y2ytLJr9/Dsu7IntUi5z/w0h6Rjnzw==');
const options = { mode: 'module', prefixIdentifiers: true, hoistStatic: false, comments: true, filename: 'CompleteEntities.vue' };
const cases = [
  ['text', '<p>&fjlig; &NotEqualTilde; &acE; &nparsl;</p>'],
  ['attributes', '<div title="&fjlig; &NotEqualTilde;" class="&fjlig; fj"></div>'],
  ['v-pre', '<div v-pre title="&fjlig;">&fjlig; &NotEqualTilde;</div>'],
  ['table', '<table><div title="&fjlig;">&NotEqualTilde;</div><tr><td>&fjlig;</td></tr></table>'],
  ['context', '<p title="&amp=1 &timesX &#128; &unknown;">&amp=1 &timesX &#128; &unknown;</p>'],
];
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const fixtures = cases.map(([id, source]) => {
  const warnings = [];
  const code = dom.compile(source, { ...options, onWarn(warning) { warnings.push({ code: warning.code, message: warning.message }); } }).code;
  const ssrCode = ssr.compile(source, options).code;
  return { id, source, code, sourceSha256: hash(source), codeSha256: hash(code), ssrCode, ssrCodeSha256: hash(ssrCode), warnings };
});
const result = { schema: 'vize.complete-entity-vue-reference', compiler: { name: '@vue/compiler-dom', version: domPackage.version, integrity: locked('@vue/compiler-dom').integrity }, ssrCompiler: { name: '@vue/compiler-ssr', version: ssrPackage.version, integrity: locked('@vue/compiler-ssr').integrity }, options, fixtures };
fs.writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(fixtures.map(({ id, sourceSha256, codeSha256, warnings }) => ({ id, sourceSha256, codeSha256, warnings })), null, 2));
