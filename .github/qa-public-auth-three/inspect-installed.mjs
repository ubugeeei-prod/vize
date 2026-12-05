import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { identity, owned, save } from './io.mjs';

delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
const root = fs.realpathSync(process.argv[2]), output = process.argv[3];
const require = createRequire(path.join(root, 'package.json'));
const binding = require('@vizejs/native');
const images = Object.keys(require.cache).filter(f => f.endsWith('.node')).map(f => identity(owned(root, f)));
assert.equal(images.length, 1);
const platformNode = owned(root, require.resolve('@vizejs/native-linux-x64-gnu'));
assert.equal(images[0].realpath, platformNode);
assert.equal(typeof binding.getNativeBuildToken, 'function');
const token = binding.getNativeBuildToken(); assert.match(token, /^[a-f0-9]{32}$/);
save(output, { images, platformNode, nativeBuildToken: token, credentialVariables: ['GH_TOKEN', 'GITHUB_TOKEN', 'NODE_AUTH_TOKEN', 'NPM_TOKEN'].filter(k => process.env[k] !== undefined) });
