import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { scripts, root, version, save, read, hash, run, requireSuccess, caseResult, install } from './evidence.mjs';

install({ typescript: '6.0.3' });
requireSuccess(run('download-vsix', 'gh', ['release', 'download', `v${version}`, '--repo', 'ubugeeei-prod/vize', '--pattern', 'vize.vsix', '--dir', root], { githubToken: true }), 'Public universal VSIX download');
const vsix = path.join(root, 'vize.vsix');
requireSuccess(run('extract-vsix', 'unzip', ['-q', vsix, '-d', path.join(root, 'vsix')]), 'VSIX extraction');
const extension = path.join(root, 'vsix/extension');
const manifest = read(path.join(extension, 'package.json'));
assert.equal(manifest.version, version, 'Embedded public VSIX version');
save('vsix-identity.json', { version: manifest.version, sha256: hash(vsix), bytes: fs.statSync(vsix).size, publisher: manifest.publisher, name: manifest.name, boundary: 'Real public extension bundle and packaged TS plugin, driven by a VSCode API fixture. This is not an actual user VSCode session.' });
const tsFile = path.join(root, 'node_modules/typescript/lib/typescript.js');
const result = run('editor-public-v3', process.execPath, [path.join(scripts, 'editor-public-consumer.mjs'), extension, tsFile, '--observe']);
requireSuccess(result, 'Editor raw observation');
const report = JSON.parse(result.stdout);
save('editor-public-v3.json', report);
const conditional = report.results.conditionalNavigation;
caseResult('editor-14428-conditional', conditional, conditional.passed === true, conditional.passed === false && conditional.stack?.includes('AssertionError [ERR_ASSERTION]') && conditional.message.includes('/conditional/Require.vue') && conditional.message.includes('/conditional/Import.vue'));
const linked = report.results.linkedPathIdentity;
caseResult('editor-14428-linked-control', linked, linked.passed === true, false);
const trust = report.results.trustDiscovery;
caseResult('editor-14439-trust', trust, trust.passed === true, trust.passed === false && trust.stack?.includes('AssertionError [ERR_ASSERTION]') && trust.message === 'public extension must discover existing Vue files after trust\n\n0 !== 1\n');
// Additional JS resolver observation uses a controlled projection producer.
// Its report explicitly excludes native engine and project config qualification.
requireSuccess(run('editor-controlled-projection', process.execPath, [path.join(scripts, 'editor-conditional-fallback-public-consumer.mjs'), extension, tsFile, '--observe']), 'Controlled JS resolver raw observation');
