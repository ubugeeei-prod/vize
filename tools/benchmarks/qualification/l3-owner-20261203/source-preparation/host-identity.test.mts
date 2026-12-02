import {test} from 'node:test';
import {throws,doesNotThrow} from 'node:assert/strict';
import {validateVersions} from './host-identity.mts';
const rustc='rustc 1.100.0 (0ef1bc386 2026-11-09)\nbinary: rustc\ncommit-hash: 0ef1bc386059596dada8fb65b50425aab2ea637a\nhost: x86_64-unknown-linux-gnu\nrelease: 1.100.0\n';
const cargo='cargo 1.100.0 (3acc79c0c 2026-11-05)\n';
test('actual qualified Linux version envelope admitted',()=>doesNotThrow(()=>validateVersions(rustc,cargo)));
test('Darwin host cannot substitute for Linux identity',()=>throws(()=>validateVersions(rustc.replace('x86_64-unknown-linux-gnu','aarch64-apple-darwin'),cargo)));
test('other toolchain commit/version remains refused',()=>{throws(()=>validateVersions(rustc.replace('0ef1bc386059596dada8fb65b50425aab2ea637a','0'.repeat(40)),cargo));throws(()=>validateVersions(rustc,cargo.replace('1.100.0','1.100.1')));});
